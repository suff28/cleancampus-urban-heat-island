BEGIN;

-- Keep dashboard reads fast as sensor_readings grows.
CREATE INDEX IF NOT EXISTS sensor_readings_sensor_recorded_idx
  ON sensor_readings (sensor_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS sensor_readings_recorded_idx
  ON sensor_readings (recorded_at DESC);

CREATE INDEX IF NOT EXISTS alert_events_active_started_idx
  ON alert_events (started_at DESC)
  WHERE cleared_at IS NULL;

CREATE INDEX IF NOT EXISTS sensor_locations_active_sensor_zone_idx
  ON sensor_locations (sensor_id, zone_id)
  WHERE ended_at IS NULL;

CREATE INDEX IF NOT EXISTS sensor_locations_active_zone_sensor_idx
  ON sensor_locations (zone_id, sensor_id)
  WHERE ended_at IS NULL;

CREATE INDEX IF NOT EXISTS gateway_sensors_sensor_gateway_idx
  ON gateway_sensors (sensor_id, gateway_id);

CREATE OR REPLACE VIEW sensor_dashboard_view AS
WITH active AS (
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
LEFT JOIN LATERAL (
  SELECT sr.recorded_at AS latest_recorded_at
  FROM sensor_readings sr
  WHERE sr.sensor_id = s.sensor_id
  ORDER BY sr.recorded_at DESC
  LIMIT 1
) latest ON true
LEFT JOIN active ON active.sensor_id = s.sensor_id;

COMMIT;
