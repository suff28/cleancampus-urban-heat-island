BEGIN;

-- Final gateway payload:
-- {address, length, temperature, humidity, voltage, rssi, snr, timestamp}
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS length NUMERIC;

-- Keep a small recent sample for dashboard testing, but remove older fake/demo rows.
-- Change the "5" below before running if the team wants to preserve more history.
WITH ranked_readings AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY sensor_id
      ORDER BY recorded_at DESC, id DESC
    ) AS row_number
  FROM sensor_readings
)
DELETE FROM sensor_readings
WHERE id IN (
  SELECT id
  FROM ranked_readings
  WHERE row_number > 5
);

CREATE OR REPLACE VIEW sensor_dashboard_view AS
WITH latest AS (
  SELECT sensor_id, MAX(recorded_at) AS latest_recorded_at
  FROM sensor_readings
  GROUP BY sensor_id
),
active AS (
  SELECT
    sensor_id,
    COUNT(*)::int AS alert_count,
    ARRAY_AGG(alert_type ORDER BY alert_type) AS alert_types
  FROM alert_events
  WHERE cleared_at IS NULL
  GROUP BY sensor_id
)
SELECT
  s.sensor_id AS id,
  s.sensor_id,
  s.address,
  CONCAT('SENSOR_', s.address) AS device_code,
  CONCAT('SENSOR_', s.address) AS device_name,
  s.status,
  sl.installed_at,
  sl.zone_id,
  sl.surface_type,
  z.name AS zone_name,
  z.center_latitude,
  z.center_longitude,
  sl.latitude,
  sl.longitude,
  latest.latest_recorded_at,
  COALESCE(active.alert_count, 0) AS alert_count,
  COALESCE(active.alert_types, ARRAY[]::text[]) AS alert_types
FROM sensors s
JOIN sensor_locations sl
  ON sl.sensor_id = s.sensor_id
 AND sl.ended_at IS NULL
JOIN zones z ON z.id = sl.zone_id
LEFT JOIN latest ON latest.sensor_id = s.sensor_id
LEFT JOIN active ON active.sensor_id = s.sensor_id;

CREATE OR REPLACE VIEW sensor_reading_view AS
SELECT
  sr.id,
  sr.sensor_id,
  sr.gateway_id,
  s.address,
  CONCAT('SENSOR_', s.address) AS device_code,
  CONCAT('SENSOR_', s.address) AS device_name,
  sl.zone_id,
  z.name AS zone_name,
  sl.surface_type,
  z.center_latitude,
  z.center_longitude,
  sl.latitude,
  sl.longitude,
  sr.temperature,
  sr.humidity,
  sr.voltage,
  sr.rssi,
  sr.snr,
  sr.recorded_at,
  COALESCE(active.alert_count, 0) AS active_alert_count,
  COALESCE(active.alert_types, ARRAY[]::text[]) AS active_alert_types,
  sr.length
FROM sensor_readings sr
JOIN sensors s ON s.sensor_id = sr.sensor_id
JOIN sensor_locations sl
  ON sl.sensor_id = s.sensor_id
 AND sl.ended_at IS NULL
JOIN zones z ON z.id = sl.zone_id
LEFT JOIN (
  SELECT
    sensor_id,
    COUNT(*)::int AS alert_count,
    ARRAY_AGG(alert_type ORDER BY alert_type) AS alert_types
  FROM alert_events
  WHERE cleared_at IS NULL
  GROUP BY sensor_id
) active ON active.sensor_id = s.sensor_id;

COMMIT;
