const demoGeneratedAt = new Date('2026-08-11T23:50:00Z');

function demoIso(minutesAgo) {
  return new Date(demoGeneratedAt.getTime() - minutesAgo * 60000).toISOString();
}

function demoDevice({ id, address, zoneId, zoneName, surfaceType, latitude, longitude, latestMinutesAgo, alertTypes = [] }) {
  const latest = latestMinutesAgo === null ? null : demoIso(latestMinutesAgo);

  return {
    id,
    device_code: `SENSOR_${address}`,
    device_name: `SENSOR_${address}`,
    zone_id: zoneId,
    zone_name: zoneName,
    surface_type: surfaceType,
    latitude,
    longitude,
    latest_recorded_at: latest,
    alert_types: alertTypes
  };
}

const demoZones = [
  {
    id: 1,
    name: 'Kenmore Classroom Building',
    description: 'Sensors near mixed asphalt, pavement, and grass surfaces.',
    center_latitude: 42.34965,
    center_longitude: -71.10095
  },
  {
    id: 2,
    name: 'College of Communication',
    description: 'Sensors placed near grass and cement pavement edges.',
    center_latitude: 42.34927,
    center_longitude: -71.10234
  },
  {
    id: 3,
    name: 'Marsh Plaza',
    description: 'Sensors monitoring open campus plaza and nearby grass surfaces.',
    center_latitude: 42.35021,
    center_longitude: -71.10670
  }
];

const demoDevices = [
  demoDevice({ id: 1, address: 101, zoneId: 1, zoneName: 'Kenmore Classroom Building', surfaceType: 'Asphalt', latitude: 42.34974, longitude: -71.10074, latestMinutesAgo: 8 }),
  demoDevice({ id: 2, address: 102, zoneId: 1, zoneName: 'Kenmore Classroom Building', surfaceType: 'Cement pavement edge', latitude: 42.34955, longitude: -71.10099, latestMinutesAgo: 11, alertTypes: ['missing_data'] }),
  demoDevice({ id: 3, address: 103, zoneId: 1, zoneName: 'Kenmore Classroom Building', surfaceType: 'Grass', latitude: 42.34985, longitude: -71.10122, latestMinutesAgo: 6 }),
  demoDevice({ id: 5, address: 201, zoneId: 2, zoneName: 'College of Communication', surfaceType: 'Grass', latitude: 42.34933, longitude: -71.10254, latestMinutesAgo: 2 }),
  demoDevice({ id: 6, address: 202, zoneId: 2, zoneName: 'College of Communication', surfaceType: 'Grass - cement pavement edge', latitude: 42.34918, longitude: -71.10228, latestMinutesAgo: 4 }),
  demoDevice({ id: 7, address: 203, zoneId: 2, zoneName: 'College of Communication', surfaceType: 'Cement pavement', latitude: 42.34928, longitude: -71.10208, latestMinutesAgo: 14, alertTypes: ['missing_data'] }),
  demoDevice({ id: 9, address: 301, zoneId: 3, zoneName: 'Marsh Plaza', surfaceType: 'Grass', latitude: 42.35031, longitude: -71.10691, latestMinutesAgo: 3 }),
  demoDevice({ id: 10, address: 302, zoneId: 3, zoneName: 'Marsh Plaza', surfaceType: 'Brick pavement edge', latitude: 42.35018, longitude: -71.10669, latestMinutesAgo: 5 }),
  demoDevice({ id: 11, address: 303, zoneId: 3, zoneName: 'Marsh Plaza', surfaceType: 'Open plaza pavement', latitude: 42.35004, longitude: -71.10643, latestMinutesAgo: 2 })
];

function demoReading(device, index) {
  const zoneOffset = Number(device.zone_id) * 0.6;
  const surfaceOffset = device.surface_type.toLowerCase().includes('asphalt') || device.surface_type.toLowerCase().includes('pavement') ? 1.4 : 0;
  const wave = Math.sin(index / 2) * 0.8;

  return {
    id: Number(`${device.id}${index}`),
    sensor_id: device.id,
    device_code: device.device_code,
    device_name: device.device_name,
    zone_id: device.zone_id,
    zone_name: device.zone_name,
    surface_type: device.surface_type,
    length: 32,
    temperature: (80.8 + zoneOffset + surfaceOffset + wave).toFixed(2),
    humidity: (48.5 - zoneOffset - surfaceOffset + Math.cos(index / 3) * 1.2).toFixed(2),
    voltage: (3.27 + (device.id % 4) * 0.01).toFixed(3),
    rssi: -72 - (device.id % 6),
    snr: 9 + (device.id % 3),
    recorded_at: demoIso(index * 5 + (device.id % 3)),
    active_alert_types: device.alert_types
  };
}

const demoReadings = demoDevices
  .filter(device => device.latest_recorded_at)
  .flatMap(device => Array.from({ length: 16 }, (_, index) => demoReading(device, index)))
  .sort((a, b) => new Date(b.recorded_at) - new Date(a.recorded_at));

const demoAlerts = demoDevices
  .filter(device => device.alert_types.length)
  .map((device, index) => ({
    id: index + 1,
    sensor_id: device.id,
    device_code: device.device_code,
    device_name: device.device_name,
    zone_id: device.zone_id,
    zone_name: device.zone_name,
    alert_type: 'missing_data',
    message: `${device.device_code} has not reported within the expected time window.`,
    last_seen_at: device.latest_recorded_at,
    started_at: device.latest_recorded_at,
    cleared_at: null,
    status: 'active',
    details: { latest_recorded_at: device.latest_recorded_at }
  }));

function demoZoneSummaries() {
  return demoZones.map(zone => {
    const devices = demoDevices.filter(device => Number(device.zone_id) === Number(zone.id));
    const readings = demoReadings.filter(reading => Number(reading.zone_id) === Number(zone.id)).slice(0, 40);
    const alerts = demoAlerts.filter(alert => Number(alert.zone_id) === Number(zone.id) && !alert.cleared_at);
    const latestTimes = devices.map(device => device.latest_recorded_at).filter(Boolean).map(value => new Date(value).getTime());
    const avg = key => {
      const values = readings.map(reading => Number(reading[key])).filter(Number.isFinite);
      return values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1) : null;
    };

    return {
      ...zone,
      sensor_count: devices.length,
      reporting_count: devices.filter(device => device.latest_recorded_at).length,
      active_alerts: alerts.length,
      missing_alerts: alerts.filter(alert => alert.alert_type === 'missing_data').length,
      avg_temperature: avg('temperature'),
      avg_humidity: avg('humidity'),
      last_recorded_at: latestTimes.length ? new Date(Math.max(...latestTimes)).toISOString() : null
    };
  });
}

function filterDemoByQuery(items, query) {
  let result = [...items];
  const zoneId = query.get('zone_id');
  const sensorId = query.get('sensor_id');
  const limit = Number(query.get('limit') || 100);

  if (zoneId && zoneId !== 'all') {
    result = result.filter(item => String(item.zone_id) === String(zoneId));
  }

  if (sensorId && sensorId !== 'all') {
    result = result.filter(item => String(item.sensor_id || item.id) === String(sensorId));
  }

  return result.slice(0, limit);
}

window.CLEANCAMPUS_DEMO = {
  zones: demoZones,
  devices: demoDevices,
  readings: demoReadings,
  alerts: demoAlerts,
  zoneSummaries: demoZoneSummaries(),
  filterDemoByQuery
};
