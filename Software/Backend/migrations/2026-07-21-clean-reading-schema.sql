BEGIN;

-- Gateways belong to a zone. Sensor positions/surfaces belong to sensor_locations.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'gateways'
      AND column_name = 'location_id'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'gateways'
      AND column_name = 'zone_id'
  ) THEN
    ALTER TABLE gateways RENAME COLUMN location_id TO zone_id;
  END IF;
END $$;

ALTER TABLE gateways DROP CONSTRAINT IF EXISTS gateways_location_id_fkey;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'gateways_zone_id_fkey'
  ) THEN
    ALTER TABLE gateways
      ADD CONSTRAINT gateways_zone_id_fkey
      FOREIGN KEY (zone_id)
      REFERENCES zones(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- Alert rows are tied to sensors, not legacy devices.
ALTER TABLE alert_events DROP CONSTRAINT IF EXISTS alert_events_sensor_id_fkey;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'alert_events'
      AND column_name = 'device_id'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'alert_events'
      AND column_name = 'sensor_id'
  ) THEN
    ALTER TABLE alert_events RENAME COLUMN device_id TO sensor_id;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'alert_events_sensor_id_fkey'
  ) THEN
    ALTER TABLE alert_events
      ADD CONSTRAINT alert_events_sensor_id_fkey
      FOREIGN KEY (sensor_id)
      REFERENCES sensors(sensor_id)
      ON DELETE CASCADE;
  END IF;
END $$;

-- Keep only the fields the gateway sends:
-- {address, temperature, humidity, voltage, rssi, snr, timestamp}
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS voltage NUMERIC;
UPDATE sensor_readings
SET voltage = COALESCE(voltage, battery_voltage, device_voltage, solar_cell_voltage);

ALTER TABLE sensor_readings DROP COLUMN IF EXISTS device_id;
ALTER TABLE sensor_readings DROP COLUMN IF EXISTS device_number;
ALTER TABLE sensor_readings DROP COLUMN IF EXISTS message_number;
ALTER TABLE sensor_readings DROP COLUMN IF EXISTS solar_cell_voltage;
ALTER TABLE sensor_readings DROP COLUMN IF EXISTS battery_voltage;
ALTER TABLE sensor_readings DROP COLUMN IF EXISTS device_voltage;
ALTER TABLE sensor_readings DROP COLUMN IF EXISTS mcu_temperature;
ALTER TABLE sensor_readings DROP COLUMN IF EXISTS raw_payload;

-- Views keep repeated dashboard joins out of app.js.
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
  COALESCE(active.alert_types, ARRAY[]::text[]) AS active_alert_types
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
