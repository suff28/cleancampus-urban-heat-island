BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'locations'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'zones'
  ) THEN
    ALTER TABLE locations RENAME TO zones;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'zones' AND column_name = 'latitude'
  ) THEN
    ALTER TABLE zones RENAME COLUMN latitude TO center_latitude;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'zones' AND column_name = 'longitude'
  ) THEN
    ALTER TABLE zones RENAME COLUMN longitude TO center_longitude;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'devices' AND column_name = 'location_id'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'devices' AND column_name = 'zone_id'
  ) THEN
    ALTER TABLE devices RENAME COLUMN location_id TO zone_id;
  END IF;
END $$;

ALTER TABLE devices ADD COLUMN IF NOT EXISTS location_id INTEGER;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS latitude NUMERIC(9,6);
ALTER TABLE devices ADD COLUMN IF NOT EXISTS longitude NUMERIC(9,6);
ALTER TABLE devices ADD COLUMN IF NOT EXISTS surface_type VARCHAR(80);

UPDATE devices
SET location_id = zone_id
WHERE location_id IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'devices_location_id_fkey'
  ) THEN
    ALTER TABLE devices
      ADD CONSTRAINT devices_location_id_fkey
      FOREIGN KEY (location_id) REFERENCES zones(id);
  END IF;
END $$;

WITH ranked_devices AS (
  SELECT
    id,
    zone_id,
    row_number() OVER (PARTITION BY zone_id ORDER BY id) AS rn
  FROM devices
)
UPDATE devices d
SET latitude = z.center_latitude + CASE ranked_devices.rn
      WHEN 1 THEN 0.00018
      WHEN 2 THEN -0.00018
      WHEN 3 THEN 0.00000
      ELSE 0.00000
    END,
    longitude = z.center_longitude + CASE ranked_devices.rn
      WHEN 1 THEN 0.00000
      WHEN 2 THEN 0.00000
      WHEN 3 THEN 0.00018
      ELSE -0.00018
    END
FROM ranked_devices
JOIN zones z ON z.id = ranked_devices.zone_id
WHERE d.id = ranked_devices.id
  AND (d.latitude IS NULL OR d.longitude IS NULL);

WITH surface_assignments AS (
  SELECT
    id,
    row_number() OVER (PARTITION BY zone_id ORDER BY id) AS rn
  FROM devices
)
UPDATE devices d
SET surface_type = CASE surface_assignments.rn
    WHEN 1 THEN 'Grass'
    WHEN 2 THEN 'Cement'
    WHEN 3 THEN 'Pavement'
    WHEN 4 THEN 'Parking'
    ELSE 'Mixed surface'
  END
FROM surface_assignments
WHERE d.id = surface_assignments.id
  AND d.surface_type IS NULL;

CREATE TABLE IF NOT EXISTS alert_events (
  id SERIAL PRIMARY KEY,
  device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  alert_type VARCHAR(50) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  message TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cleared_at TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS unique_active_alert_per_device_type
  ON alert_events (device_id, alert_type)
  WHERE cleared_at IS NULL;

DROP VIEW IF EXISTS locations;
CREATE VIEW locations AS
SELECT
  id,
  name,
  center_latitude AS latitude,
  center_longitude AS longitude
FROM zones;

COMMIT;
