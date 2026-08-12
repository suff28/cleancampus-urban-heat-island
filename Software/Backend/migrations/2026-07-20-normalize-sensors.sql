BEGIN;

-- Readings should use sensor_id as the origin of the data. Keep the old
-- device_id column only if it already exists, but make it nullable and mirror
-- sensor_id for older code/export compatibility.
ALTER TABLE sensor_readings ALTER COLUMN device_id DROP NOT NULL;
UPDATE sensor_readings
SET sensor_id = s.sensor_id
FROM sensors s
WHERE sensor_readings.sensor_id IS NULL
  AND sensor_readings.device_id = s.device_id;
UPDATE sensor_readings
SET device_id = sensor_id
WHERE sensor_id IS NOT NULL;

-- alert_events.device_id is retained as a compatibility column name, but it
-- now stores sensor_id values.
ALTER TABLE alert_events DROP CONSTRAINT IF EXISTS alert_events_device_id_fkey;
UPDATE alert_events
SET device_id = s.sensor_id
FROM sensors s
WHERE alert_events.device_id = s.device_id;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'alert_events_sensor_id_fkey'
  ) THEN
    ALTER TABLE alert_events
      ADD CONSTRAINT alert_events_sensor_id_fkey
      FOREIGN KEY (device_id)
      REFERENCES sensors(sensor_id)
      ON DELETE CASCADE;
  END IF;
END $$;

-- location_id should point to the current sensor_locations row, not zones.
ALTER TABLE sensors DROP CONSTRAINT IF EXISTS sensors_location_id_fkey;
ALTER TABLE sensors ADD COLUMN IF NOT EXISTS sensor_location_id INTEGER;

UPDATE sensors s
SET sensor_location_id = sl.id
FROM sensor_locations sl
WHERE sl.sensor_id = s.sensor_id
  AND sl.ended_at IS NULL;

ALTER TABLE sensors DROP COLUMN IF EXISTS location_id;
ALTER TABLE sensors RENAME COLUMN sensor_location_id TO location_id;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'sensors_location_id_fkey'
  ) THEN
    ALTER TABLE sensors
      ADD CONSTRAINT sensors_location_id_fkey
      FOREIGN KEY (location_id)
      REFERENCES sensor_locations(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- Keep sensors as the single source of truth for sensor/device identity.
ALTER TABLE sensors DROP COLUMN IF EXISTS device_id;

-- Remove the duplicated dashboard bridge table after all active queries use sensors.
DROP VIEW IF EXISTS locations;
DROP TABLE IF EXISTS devices CASCADE;

COMMIT;
