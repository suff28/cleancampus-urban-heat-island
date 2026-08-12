require('dotenv').config();

const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const frontendDir = path.join(__dirname, '..', 'Frontend');
const SENSOR_API_KEY = process.env.SENSOR_API_KEY || '';
const SENSOR_SILENCE_MINUTES = Number(process.env.SENSOR_SILENCE_MINUTES || 10);
const SENSOR_SILENCE_MS = SENSOR_SILENCE_MINUTES * 60 * 1000;
const TEMP_MIN_THRESHOLD = Number(process.env.TEMP_MIN_THRESHOLD || 0);
const TEMP_MAX_THRESHOLD = Number(process.env.TEMP_MAX_THRESHOLD || 120);
const HUMIDITY_MIN_THRESHOLD = Number(process.env.HUMIDITY_MIN_THRESHOLD || 0);
const HUMIDITY_MAX_THRESHOLD = Number(process.env.HUMIDITY_MAX_THRESHOLD || 100);
const ALERT_SWEEP_INTERVAL_MS = 60 * 1000;
const CSV_EXPORT_MAX_ROWS = Number(process.env.CSV_EXPORT_MAX_ROWS || 5000);
const ALERT_QUERY_LIMIT = Number(process.env.ALERT_QUERY_LIMIT || 200);
const READINGS_QUERY_LIMIT = Number(process.env.READINGS_QUERY_LIMIT || 100);

let alertSweepPromise = null;
let alertSweepLastStartedAt = 0;

const pool = new Pool({
  user: process.env.PGUSER || 'ubuntu',
  host: process.env.PGHOST || 'localhost',
  database: process.env.PGDATABASE || 'iot_demo',
  password: process.env.PGPASSWORD || '',
  port: Number(process.env.PGPORT || 5432),
});

app.use(cors());
app.use(express.json());
app.use(express.static(frontendDir));

function toNumber(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isMissing(value) {
  return value === undefined || value === null || value === '';
}

function buildSensorFilters(query, params, alias = 's', locationAlias = 'sl') {
  const filters = [];
  const zoneId = query.zone_id;
  const sensorId = query.sensor_id;

  if (zoneId) {
    params.push(zoneId);
    filters.push(`${locationAlias}.zone_id = $${params.length}`);
  }

  if (sensorId) {
    params.push(sensorId);
    filters.push(`${alias}.sensor_id = $${params.length}`);
  }

  return filters;
}

function sensorDisplayExpression(alias = 's') {
  return `CONCAT('SENSOR_', ${alias}.address)`;
}

function buildReadingTimeFilters(query, params, readingAlias = 'sr') {
  const filters = [];

  if (query.range_days && query.range_days !== 'all') {
    const rangeDays = Number.parseInt(query.range_days, 10);
    if (Number.isInteger(rangeDays) && rangeDays > 0) {
      params.push(rangeDays);
      filters.push(`${readingAlias}.recorded_at >= CURRENT_TIMESTAMP - ($${params.length}::int * INTERVAL '1 day')`);
    }
  }

  if (query.start_date) {
    params.push(query.start_date);
    filters.push(`${readingAlias}.recorded_at >= $${params.length}::timestamp`);
  }

  if (query.end_date) {
    params.push(query.end_date);
    filters.push(`${readingAlias}.recorded_at <= $${params.length}::timestamp`);
  }

  return filters;
}

function escapeCsv(value) {
  if (value === null || value === undefined) {
    return '';
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  const stringValue = String(value);
  if (/[",\n]/.test(stringValue)) {
    return `"${stringValue.replaceAll('"', '""')}"`;
  }

  return stringValue;
}

function getBoundedLimit(value, defaultLimit, maxLimit) {
  const parsedLimit = Number.parseInt(value, 10);

  if (!Number.isInteger(parsedLimit) || parsedLimit <= 0) {
    return defaultLimit;
  }

  return Math.min(parsedLimit, maxLimit);
}

function requireSensorApiKey(req, res, next) {
  if (!SENSOR_API_KEY) {
    return res.status(500).json({ error: 'Sensor API key is not configured on the server' });
  }

  const authHeader = req.get('authorization') || '';
  const expectedValue = `Bearer ${SENSOR_API_KEY}`;

  if (authHeader !== expectedValue) {
    return res.status(401).json({ error: 'Unauthorized sensor ingest request' });
  }

  return next();
}

async function upsertAlert({ sensorId, alertType, message, details = {} }) {
  const serializedDetails = JSON.stringify(details);
  const updateResult = await pool.query(
    `
      UPDATE alert_events
      SET message = $3,
          details = $4::jsonb,
          status = 'active',
          last_seen_at = CURRENT_TIMESTAMP,
          cleared_at = NULL
      WHERE sensor_id = $1
        AND alert_type = $2
        AND cleared_at IS NULL
      RETURNING *
    `,
    [sensorId, alertType, message, serializedDetails]
  );

  if (updateResult.rowCount > 0) {
    return updateResult.rows[0];
  }

  const insertResult = await pool.query(
    `
      INSERT INTO alert_events (
        sensor_id,
        alert_type,
        status,
        message,
        details,
        started_at,
        last_seen_at
      )
      VALUES ($1, $2, 'active', $3, $4::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      RETURNING *
    `,
    [sensorId, alertType, message, serializedDetails]
  );

  return insertResult.rows[0];
}

async function clearAlert({ sensorId, alertType, details = {} }) {
  const serializedDetails = JSON.stringify(details);

  await pool.query(
    `
      UPDATE alert_events
      SET status = 'cleared',
          details = details || $3::jsonb,
          last_seen_at = CURRENT_TIMESTAMP,
          cleared_at = CURRENT_TIMESTAMP
      WHERE sensor_id = $1
        AND alert_type = $2
        AND cleared_at IS NULL
    `,
    [sensorId, alertType, serializedDetails]
  );
}

async function getActiveSensorLocation(client, sensorId) {
  const result = await client.query(
    `
      SELECT
        sl.zone_id,
        sl.latitude,
        sl.longitude,
        sl.surface_type,
        sl.description,
        z.name AS zone_name
      FROM sensor_locations sl
      JOIN zones z ON z.id = sl.zone_id
      WHERE sl.sensor_id = $1
        AND sl.ended_at IS NULL
      ORDER BY sl.installed_at DESC, sl.id DESC
      LIMIT 1
    `,
    [sensorId]
  );

  return result.rows[0] || null;
}

async function getSensorByAddress(client, address) {
  const existing = await client.query(
    `
      SELECT sensor_id, network_id, address, location_id, description, status
      FROM sensors
      WHERE address = $1
    `,
    [address]
  );

  if (existing.rowCount > 0) {
    const activeLocation = await getActiveSensorLocation(client, existing.rows[0].sensor_id);
    if (!activeLocation) {
      const error = new Error(`Sensor address ${address} is registered but has no active sensor location`);
      error.statusCode = 409;
      throw error;
    }

    return existing.rows[0];
  }

  const error = new Error(`Unregistered sensor address ${address}`);
  error.statusCode = 404;
  throw error;
}

async function resolveReadingSensor(client, address) {
  return getSensorByAddress(client, address);
}

async function resolveReadingGateway(client, sensorId) {
  const result = await client.query(
    `
      SELECT gateway_id
      FROM gateway_sensors
      WHERE sensor_id = $1
      ORDER BY id DESC
      LIMIT 1
    `,
    [sensorId]
  );

  return result.rows[0]?.gateway_id || null;
}

async function evaluateThresholdAlerts(reading) {
  const temperature = toNumber(reading.temperature);
  const humidity = toNumber(reading.humidity);

  if (temperature !== null && (temperature < TEMP_MIN_THRESHOLD || temperature > TEMP_MAX_THRESHOLD)) {
    await upsertAlert({
      sensorId: reading.sensor_id,
      alertType: 'temperature_out_of_range',
      message: `Temperature ${temperature} is outside the allowed range (${TEMP_MIN_THRESHOLD}-${TEMP_MAX_THRESHOLD}).`,
      details: {
        current_value: temperature,
        min_threshold: TEMP_MIN_THRESHOLD,
        max_threshold: TEMP_MAX_THRESHOLD,
        recorded_at: reading.recorded_at,
      },
    });
  } else {
    await clearAlert({
      sensorId: reading.sensor_id,
      alertType: 'temperature_out_of_range',
      details: { cleared_at_reading: reading.recorded_at },
    });
  }

  if (humidity !== null && (humidity < HUMIDITY_MIN_THRESHOLD || humidity > HUMIDITY_MAX_THRESHOLD)) {
    await upsertAlert({
      sensorId: reading.sensor_id,
      alertType: 'humidity_out_of_range',
      message: `Humidity ${humidity} is outside the allowed range (${HUMIDITY_MIN_THRESHOLD}-${HUMIDITY_MAX_THRESHOLD}).`,
      details: {
        current_value: humidity,
        min_threshold: HUMIDITY_MIN_THRESHOLD,
        max_threshold: HUMIDITY_MAX_THRESHOLD,
        recorded_at: reading.recorded_at,
      },
    });
  } else {
    await clearAlert({
      sensorId: reading.sensor_id,
      alertType: 'humidity_out_of_range',
      details: { cleared_at_reading: reading.recorded_at },
    });
  }
}

async function checkSilentSensors() {
  const result = await pool.query(`
    SELECT
      s.sensor_id,
      ${sensorDisplayExpression('s')} AS sensor_label,
      latest.latest_recorded_at
    FROM sensors s
    LEFT JOIN LATERAL (
      SELECT sr.recorded_at AS latest_recorded_at
      FROM sensor_readings sr
      WHERE sr.sensor_id = s.sensor_id
      ORDER BY sr.recorded_at DESC
      LIMIT 1
    ) latest ON true
    ORDER BY s.sensor_id
  `);

  const now = Date.now();

  for (const row of result.rows) {
    const latestRecordedAt = row.latest_recorded_at ? new Date(row.latest_recorded_at) : null;
    const isSilent = !latestRecordedAt || now - latestRecordedAt.getTime() > SENSOR_SILENCE_MS;

    if (isSilent) {
      await upsertAlert({
        sensorId: row.sensor_id,
        alertType: 'missing_data',
        message: latestRecordedAt
          ? `${row.sensor_label} has not sent data for more than ${SENSOR_SILENCE_MINUTES} minutes.`
          : `${row.sensor_label} has not sent any data yet.`,
        details: {
          latest_recorded_at: latestRecordedAt ? latestRecordedAt.toISOString() : null,
          silence_minutes: SENSOR_SILENCE_MINUTES,
        },
      });
    } else {
      await clearAlert({
        sensorId: row.sensor_id,
        alertType: 'missing_data',
        details: { latest_recorded_at: latestRecordedAt.toISOString() },
      });
    }
  }
}

async function runAlertSweep({ force = false } = {}) {
  const now = Date.now();

  if (!force && now - alertSweepLastStartedAt < ALERT_SWEEP_INTERVAL_MS) {
    return;
  }

  if (!alertSweepPromise) {
    alertSweepLastStartedAt = now;
    alertSweepPromise = checkSilentSensors().finally(() => {
      alertSweepPromise = null;
    });
  }

  await alertSweepPromise;
}

app.get('/', (req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'));
});

app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'));
});

async function getZonesHandler(req, res) {
  try {
    const result = await pool.query(`
      SELECT id, name, center_latitude, center_longitude
      FROM zones
      ORDER BY id
    `);

    res.json(result.rows);
  } catch (error) {
    console.error('Zones query error:', error);
    res.status(500).json({ error: 'Failed to fetch zones' });
  }
}

app.get('/api/zones', getZonesHandler);
app.get('/api/locations', getZonesHandler);

app.get('/api/devices', async (req, res) => {
  try {
    const params = [];
    const filters = buildSensorFilters(req.query, params, 'sdv', 'sdv');
    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';

    const result = await pool.query(
      `
        SELECT *
        FROM sensor_dashboard_view sdv
        ${whereClause}
        ORDER BY sdv.address, sdv.sensor_id
      `,
      params
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Devices query error:', error);
    res.status(500).json({ error: 'Failed to fetch devices' });
  }
});

app.get('/api/alerts', async (req, res) => {
  try {
    const params = [];
    const filters = buildSensorFilters(req.query, params, 's', 'sl');
    const activeOnly = req.query.active_only !== 'false';
    const alertLimit = getBoundedLimit(req.query.limit, ALERT_QUERY_LIMIT, 1000);

    if (activeOnly) {
      filters.push('a.cleared_at IS NULL');
    }

    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    params.push(alertLimit);

    const result = await pool.query(
      `
        SELECT
          a.id,
          a.sensor_id,
          CONCAT('SENSOR_', s.address) AS device_code,
          ${sensorDisplayExpression('s')} AS device_name,
          sl.zone_id,
          z.name AS zone_name,
          sl.surface_type,
          a.alert_type,
          a.status,
          a.message,
          a.details,
          a.started_at,
          a.last_seen_at,
          a.cleared_at
        FROM alert_events a
        JOIN sensors s ON a.sensor_id = s.sensor_id
        JOIN sensor_locations sl
          ON sl.sensor_id = s.sensor_id
         AND sl.ended_at IS NULL
        JOIN zones z ON sl.zone_id = z.id
        ${whereClause}
        ORDER BY a.started_at DESC
        LIMIT $${params.length}
      `,
      params
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Alerts query error:', error);
    res.status(500).json({ error: 'Failed to fetch alerts' });
  }
});

app.get('/api/zone-summaries', async (req, res) => {
  try {
    runAlertSweep().catch(error => {
      console.error('Alert sweep error:', error);
    });

    const result = await pool.query(`
      WITH active_sensor_locations AS (
        SELECT
          s.sensor_id,
          sl.zone_id
        FROM sensors s
        JOIN sensor_locations sl
          ON sl.sensor_id = s.sensor_id
         AND sl.ended_at IS NULL
      ),
      latest_readings AS (
        SELECT
          asl.sensor_id,
          asl.zone_id,
          latest.temperature,
          latest.humidity,
          latest.recorded_at
        FROM active_sensor_locations asl
        LEFT JOIN LATERAL (
          SELECT
            sr.temperature,
            sr.humidity,
            sr.recorded_at
          FROM sensor_readings sr
          WHERE sr.sensor_id = asl.sensor_id
          ORDER BY sr.recorded_at DESC
          LIMIT 1
        ) latest ON true
      ),
      active_alerts AS (
        SELECT
          sl.zone_id,
          COUNT(*)::int AS active_alerts,
          COUNT(*) FILTER (WHERE a.alert_type = 'missing_data')::int AS missing_alerts,
          COUNT(*) FILTER (WHERE a.alert_type <> 'missing_data')::int AS anomaly_alerts
        FROM alert_events a
        JOIN sensors s ON s.sensor_id = a.sensor_id
        JOIN sensor_locations sl
          ON sl.sensor_id = s.sensor_id
         AND sl.ended_at IS NULL
        WHERE a.cleared_at IS NULL
        GROUP BY sl.zone_id
      )
      SELECT
        z.id,
        z.name,
        z.center_latitude,
        z.center_longitude,
        COUNT(s.sensor_id)::int AS sensor_count,
        COUNT(lr.recorded_at)::int AS reporting_count,
        ROUND(AVG(lr.temperature)::numeric, 1) AS avg_temperature,
        ROUND(AVG(lr.humidity)::numeric, 1) AS avg_humidity,
        MAX(lr.recorded_at) AS last_recorded_at,
        COALESCE(active_alerts.active_alerts, 0) AS active_alerts,
        COALESCE(active_alerts.missing_alerts, 0) AS missing_alerts,
        COALESCE(active_alerts.anomaly_alerts, 0) AS anomaly_alerts
      FROM zones z
      LEFT JOIN sensor_locations sl
        ON sl.zone_id = z.id
       AND sl.ended_at IS NULL
      LEFT JOIN sensors s ON s.sensor_id = sl.sensor_id
      LEFT JOIN latest_readings lr ON lr.sensor_id = s.sensor_id
      LEFT JOIN active_alerts ON active_alerts.zone_id = z.id
      GROUP BY z.id, active_alerts.active_alerts, active_alerts.missing_alerts, active_alerts.anomaly_alerts
      ORDER BY z.id
    `);

    res.json(result.rows);
  } catch (error) {
    console.error('Zone summaries query error:', error);
    res.status(500).json({ error: 'Failed to fetch zone summaries' });
  }
});

app.get('/api/readings', async (req, res) => {
  const { latest_per_device } = req.query;

  try {
    const params = [];
    const filters = [
      ...buildSensorFilters(req.query, params, 'srv', 'srv'),
      ...buildReadingTimeFilters(req.query, params, 'srv')
    ];
    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const readingLimit = getBoundedLimit(req.query.limit, READINGS_QUERY_LIMIT, 1000);
    const latestPerDevice = latest_per_device === 'true';

    params.push(readingLimit);
    const limitClause = `LIMIT $${params.length}`;

    const query = latestPerDevice
      ? `
        SELECT DISTINCT ON (srv.sensor_id) *
        FROM sensor_reading_view srv
        ${whereClause}
        ORDER BY srv.sensor_id, srv.recorded_at DESC
        ${limitClause}
      `
      : `
        SELECT *
        FROM sensor_reading_view srv
        ${whereClause}
        ORDER BY srv.recorded_at DESC
        ${limitClause}
      `;

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (error) {
    console.error('Readings query error:', error);
    res.status(500).json({ error: 'Failed to fetch sensor readings' });
  }
});

app.get('/api/readings/export.csv', async (req, res) => {
  try {
    const params = [];
    const filters = [
      ...buildSensorFilters(req.query, params, 'srv', 'srv'),
      ...buildReadingTimeFilters(req.query, params, 'srv')
    ];
    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const parsedLimit = Number.parseInt(req.query.limit, 10);
    const exportLimit = Number.isInteger(parsedLimit) && parsedLimit > 0
      ? Math.min(parsedLimit, CSV_EXPORT_MAX_ROWS)
      : CSV_EXPORT_MAX_ROWS;

    params.push(exportLimit);

    const result = await pool.query(
      `
        SELECT
          id,
          sensor_id,
          gateway_id,
          device_code,
          device_name,
          zone_name,
          surface_type,
          latitude,
          longitude,
          length,
          temperature,
          humidity,
          voltage,
          rssi,
          snr,
          recorded_at
        FROM sensor_reading_view srv
        ${whereClause}
        ORDER BY srv.recorded_at DESC
        LIMIT $${params.length}
      `,
      params
    );

    const headers = [
      'id',
      'sensor_id',
      'gateway_id',
      'device_code',
      'device_name',
      'zone_name',
      'surface_type',
      'latitude',
      'longitude',
      'length',
      'temperature',
      'humidity',
      'voltage',
      'rssi',
      'snr',
      'recorded_at'
    ];
    const csvRows = [
      headers.join(','),
      ...result.rows.map(row => headers.map(header => escapeCsv(row[header])).join(','))
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="cleancampus-readings.csv"');
    res.send(csvRows.join('\n'));
  } catch (error) {
    console.error('Readings export error:', error);
    res.status(500).json({ error: 'Failed to export sensor readings' });
  }
});

app.post('/api/readings', requireSensorApiKey, async (req, res) => {
  const requiredFields = ['address', 'length', 'temperature', 'humidity', 'voltage', 'rssi', 'snr', 'timestamp'];
  const missingFields = requiredFields.filter(field => isMissing(req.body[field]));

  if (missingFields.length) {
    return res.status(400).json({
      error: `${missingFields.join(', ')} ${missingFields.length === 1 ? 'is' : 'are'} required`,
    });
  }

  const address = toNumber(req.body.address);
  const length = toNumber(req.body.length);
  const temperature = toNumber(req.body.temperature);
  const humidity = toNumber(req.body.humidity);
  const voltage = toNumber(req.body.voltage);
  const rssi = toNumber(req.body.rssi);
  const snr = toNumber(req.body.snr);
  const timestamp = new Date(req.body.timestamp);

  if ([address, length, temperature, humidity, voltage, rssi, snr].some(value => value === null)) {
    return res.status(400).json({
      error: 'address, length, temperature, humidity, voltage, rssi, and snr must be valid numbers',
    });
  }

  if (Number.isNaN(timestamp.getTime())) {
    return res.status(400).json({ error: 'timestamp must be a valid date/time value' });
  }

  const client = await pool.connect();
  let transactionOpen = false;

  try {
    await client.query('BEGIN');
    transactionOpen = true;

    const sensor = await resolveReadingSensor(client, address);
    const gatewayId = await resolveReadingGateway(client, sensor.sensor_id);

    const result = await client.query(
      `
        INSERT INTO sensor_readings (
          sensor_id,
          gateway_id,
          length,
          temperature,
          humidity,
          voltage,
          rssi,
          snr,
          recorded_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING *
      `,
      [
        sensor.sensor_id,
        gatewayId,
        length,
        temperature,
        humidity,
        voltage,
        rssi,
        snr,
        timestamp.toISOString(),
      ]
    );

    await client.query('COMMIT');
    transactionOpen = false;

    await evaluateThresholdAlerts(result.rows[0]);
    await clearAlert({
      sensorId: sensor.sensor_id,
      alertType: 'missing_data',
      details: { latest_recorded_at: timestamp.toISOString() },
    });
    runAlertSweep().catch(error => {
      console.error('Alert sweep error:', error);
    });

    res.status(201).json({
      message: 'Sensor reading added successfully',
      reading: result.rows[0],
    });
  } catch (error) {
    if (transactionOpen) {
      await client.query('ROLLBACK');
    }
    if (!error.statusCode || error.statusCode >= 500) {
      console.error('Insert error:', error);
    }
    res.status(error.statusCode || 500).json({
      error: 'Failed to add sensor reading',
      detail: error.message,
    });
  } finally {
    client.release();
  }
});

app.listen(PORT, async () => {
  if (!SENSOR_API_KEY) {
    console.warn('Warning: SENSOR_API_KEY is not configured. Sensor ingestion will be blocked.');
  }

  try {
    await runAlertSweep({ force: true });
  } catch (error) {
    console.error('Initial alert sweep error:', error);
  }

  setInterval(() => {
    runAlertSweep({ force: true }).catch(error => {
      console.error('Alert sweep error:', error);
    });
  }, ALERT_SWEEP_INTERVAL_MS);
});
