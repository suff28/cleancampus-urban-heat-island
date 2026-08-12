BEGIN;

ALTER TABLE zones ADD COLUMN IF NOT EXISTS description TEXT;

CREATE TABLE IF NOT EXISTS sensors (
  sensor_id SERIAL PRIMARY KEY,
  network_id INTEGER NOT NULL,
  address INTEGER NOT NULL,
  device_id INTEGER UNIQUE REFERENCES devices(id) ON DELETE SET NULL,
  location_id INTEGER REFERENCES zones(id),
  description TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT sensors_network_address_unique UNIQUE (network_id, address)
);

CREATE UNIQUE INDEX IF NOT EXISTS sensors_address_unique
  ON sensors (address);

CREATE TABLE IF NOT EXISTS gateways (
  gateway_id SERIAL PRIMARY KEY,
  network_id INTEGER NOT NULL,
  address INTEGER NOT NULL,
  location_id INTEGER REFERENCES zones(id),
  description TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT gateways_network_address_unique UNIQUE (network_id, address)
);

CREATE TABLE IF NOT EXISTS gateway_sensors (
  id SERIAL PRIMARY KEY,
  gateway_id INTEGER NOT NULL REFERENCES gateways(gateway_id) ON DELETE CASCADE,
  sensor_id INTEGER NOT NULL REFERENCES sensors(sensor_id) ON DELETE CASCADE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT gateway_sensors_unique UNIQUE (gateway_id, sensor_id)
);

CREATE TABLE IF NOT EXISTS sensor_locations (
  id SERIAL PRIMARY KEY,
  sensor_id INTEGER NOT NULL REFERENCES sensors(sensor_id) ON DELETE CASCADE,
  zone_id INTEGER NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  latitude NUMERIC(9,6),
  longitude NUMERIC(9,6),
  surface_type VARCHAR(80),
  description TEXT,
  installed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS unique_active_sensor_location
  ON sensor_locations (sensor_id)
  WHERE ended_at IS NULL;

ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS sensor_id INTEGER REFERENCES sensors(sensor_id);
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS gateway_id INTEGER REFERENCES gateways(gateway_id);
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS rssi NUMERIC;
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS snr NUMERIC;
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS mcu_temperature NUMERIC;
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb;

INSERT INTO sensors (
  network_id,
  address,
  device_id,
  location_id,
  description
)
SELECT
  0 AS network_id,
  d.id AS address,
  d.id AS device_id,
  d.zone_id AS location_id,
  CONCAT('Migrated dashboard device ', d.device_code) AS description
FROM devices d
WHERE NOT EXISTS (
  SELECT 1
  FROM sensors s
  WHERE s.device_id = d.id
);

INSERT INTO sensor_locations (
  sensor_id,
  zone_id,
  latitude,
  longitude,
  surface_type,
  description,
  installed_at
)
SELECT
  s.sensor_id,
  d.zone_id,
  d.latitude,
  d.longitude,
  d.surface_type,
  CONCAT('Dashboard location for ', d.device_code),
  COALESCE(d.installed_at, CURRENT_TIMESTAMP)
FROM sensors s
JOIN devices d ON d.id = s.device_id
WHERE NOT EXISTS (
  SELECT 1
  FROM sensor_locations sl
  WHERE sl.sensor_id = s.sensor_id
    AND sl.ended_at IS NULL
);

UPDATE sensor_readings sr
SET sensor_id = s.sensor_id
FROM sensors s
WHERE s.device_id = sr.device_id
  AND sr.sensor_id IS NULL;

INSERT INTO zones (
  name,
  center_latitude,
  center_longitude,
  description
)
SELECT
  'Test Zone',
  42.349000,
  -71.106000,
  'Temporary zone for gateway and sensor test messages. Coordinates can be updated when the house test location is known.'
WHERE NOT EXISTS (
  SELECT 1
  FROM zones
  WHERE LOWER(name) = LOWER('Test Zone')
);

COMMIT;
