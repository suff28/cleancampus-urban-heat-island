let map;
let markersLayer;
let allZones = [];
let zoneSummaries = [];
let currentDevices = [];
let currentReadings = [];
let currentAlerts = [];
let dashboardRequestId = 0;
let dashboardLoadPromise = null;
let dashboardLoadQueued = false;
let sensorMarkerCache = new Map();
let zoneCenterMarker = null;
let lastMapBoundsKey = '';

const DASHBOARD_REFRESH_MS = 30000;
const DEFAULT_CENTER = [42.349, -71.106];
const IS_STATIC_DEMO = window.location.hostname.includes('github.io') || window.location.protocol === 'file:';

const statusConfig = {
  healthy: { label: 'Healthy', icon: 'OK' },
  stale: { label: 'Stale', icon: '!' },
  abnormal: { label: 'Abnormal', icon: '!' },
  offline: { label: 'Offline', icon: '--' },
  selected: { label: 'Selected', icon: '*' }
};

function formatMetric(value, suffix = '') {
  if (value === null || value === undefined || value === '') {
    return '—';
  }

  return suffix ? `${value} ${suffix}` : `${value}`;
}

function formatDateTime(value) {
  if (!value) {
    return 'No data yet';
  }

  return new Date(value).toLocaleString();
}

function formatRelativeTime(value) {
  if (!value) {
    return 'No gateway data yet';
  }

  const elapsedMs = Date.now() - new Date(value).getTime();
  const elapsedMinutes = Math.max(0, Math.round(elapsedMs / 60000));

  if (elapsedMinutes < 1) {
    return 'Just now';
  }

  if (elapsedMinutes < 60) {
    return `${elapsedMinutes} min ago`;
  }

  const elapsedHours = Math.round(elapsedMinutes / 60);
  return `${elapsedHours} hr ago`;
}

function getDeviceStatus(device) {
  return getAlertStatus(device.alert_types || [], Boolean(device.latest_recorded_at));
}

function getStatusLabel(status) {
  return statusConfig[status]?.label || status;
}

function getAlertStatus(alertTypes = [], hasReading = true) {
  if (!hasReading) {
    return 'offline';
  }

  if (alertTypes.some(type => type !== 'missing_data')) {
    return 'abnormal';
  }

  if (alertTypes.includes('missing_data')) {
    return 'stale';
  }

  return 'healthy';
}

function initializeMap() {
  map = L.map('map', { zoomControl: true }).setView(DEFAULT_CENTER, 15);

  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
  }).addTo(map);

  markersLayer = L.layerGroup().addTo(map);
}

function createSensorIcon(label, status, isSelected) {
  const classes = [
    'sensor-pin',
    `sensor-${status}`,
    isSelected ? 'sensor-selected' : ''
  ].filter(Boolean).join(' ');

  return L.divIcon({
    className: 'sensor-pin-wrapper',
    html: `<div class="${classes}"><span>${label}</span></div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17]
  });
}

function buildSensorPopup(device, status, isSelected) {
  return `
    <strong>${device.device_code}</strong><br>
    ${device.device_name}<br>
    <strong>Zone:</strong> ${device.zone_name}<br>
    <strong>Surface:</strong> ${formatMetric(device.surface_type)}<br>
    <strong>Status:</strong> ${isSelected ? 'Selected' : getStatusLabel(status)}<br>
    <strong>Last seen:</strong> ${formatRelativeTime(device.latest_recorded_at)}
  `;
}

function renderMap(devices, selectedZone, selectedSensorId) {
  if (!map) {
    initializeMap();
  }

  const bounds = [];
  const visibleSensorIds = new Set();

  devices.forEach(device => {
    const lat = Number(device.latitude);
    const lng = Number(device.longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return;
    }

    const sensorNumber = device.device_code?.split('_').pop() || device.device_code;
    const isSelected = selectedSensorId !== 'all' && String(device.id) === String(selectedSensorId);
    const status = isSelected ? 'selected' : getDeviceStatus(device);
    const markerKey = String(device.id);
    const markerSignature = [
      lat,
      lng,
      sensorNumber,
      status,
      isSelected,
      device.latest_recorded_at,
      device.alert_types?.join('|') || ''
    ].join(':');
    const cachedMarker = sensorMarkerCache.get(markerKey);

    visibleSensorIds.add(markerKey);

    if (cachedMarker) {
      cachedMarker.marker.setLatLng([lat, lng]);
      if (cachedMarker.signature !== markerSignature) {
        cachedMarker.marker.setIcon(createSensorIcon(sensorNumber, status, isSelected));
        cachedMarker.marker.setPopupContent(buildSensorPopup(device, status, isSelected));
        cachedMarker.signature = markerSignature;
      }
    } else {
      const marker = L.marker([lat, lng], {
        icon: createSensorIcon(sensorNumber, status, isSelected)
      });

      marker.bindPopup(buildSensorPopup(device, status, isSelected));
      markersLayer.addLayer(marker);
      sensorMarkerCache.set(markerKey, { marker, signature: markerSignature });
    }

    bounds.push([lat, lng]);
  });

  sensorMarkerCache.forEach((cachedMarker, markerKey) => {
    if (!visibleSensorIds.has(markerKey)) {
      markersLayer.removeLayer(cachedMarker.marker);
      sensorMarkerCache.delete(markerKey);
    }
  });

  if (selectedZone) {
    const lat = Number(selectedZone.center_latitude);
    const lng = Number(selectedZone.center_longitude);

    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      if (!zoneCenterMarker) {
        zoneCenterMarker = L.circleMarker([lat, lng], {
          radius: 10,
          color: '#2563eb',
          fillColor: '#dbeafe',
          fillOpacity: 1,
          weight: 2
        });

        markersLayer.addLayer(zoneCenterMarker);
      }

      zoneCenterMarker.setLatLng([lat, lng]);
      zoneCenterMarker.bindPopup(`<strong>${selectedZone.name}</strong><br>Zone center`);
      bounds.push([lat, lng]);
    }
  } else if (zoneCenterMarker) {
    markersLayer.removeLayer(zoneCenterMarker);
    zoneCenterMarker = null;
  }

  const boundsKey = [
    selectedZone?.id || 'all',
    selectedSensorId || 'all',
    devices.map(device => device.id).join(',')
  ].join(':');

  if (!bounds.length) {
    if (lastMapBoundsKey !== boundsKey) {
      map.setView(DEFAULT_CENTER, 15);
      lastMapBoundsKey = boundsKey;
    }
    return;
  }

  if (lastMapBoundsKey === boundsKey) {
    return;
  }

  if (bounds.length === 1) {
    map.setView(bounds[0], 17);
    lastMapBoundsKey = boundsKey;
    return;
  }

  map.fitBounds(bounds, { padding: [38, 38] });
  lastMapBoundsKey = boundsKey;
}

function getLatestGatewayTime(readings, summaries) {
  const times = [
    ...readings.map(reading => reading.recorded_at),
    ...summaries.map(summary => summary.last_recorded_at)
  ].filter(Boolean).map(value => new Date(value).getTime());

  if (!times.length) {
    return null;
  }

  return new Date(Math.max(...times)).toISOString();
}

function renderCriticalStrip(alerts, readings) {
  const strip = document.getElementById('critical-strip');
  const activeAlerts = alerts.filter(alert => !alert.cleared_at);
  const missingCount = activeAlerts.filter(alert => alert.alert_type === 'missing_data').length;
  const humidityCount = activeAlerts.filter(alert => alert.alert_type === 'humidity_out_of_range').length;
  const temperatureCount = activeAlerts.filter(alert => alert.alert_type === 'temperature_out_of_range').length;
  const latestGatewayTime = getLatestGatewayTime(readings, zoneSummaries);
  const hasCritical = activeAlerts.length > 0;

  strip.className = `critical-strip ${hasCritical ? 'critical-active' : 'critical-clear'}`;
  strip.innerHTML = `
    <div>
      <strong>${hasCritical ? 'Network Attention' : 'Network Healthy'}</strong>
      <span>${missingCount} silent</span>
      <span>${humidityCount} humidity</span>
      <span>${temperatureCount} temperature</span>
    </div>
    <div class="gateway-time">Gateway ${formatRelativeTime(latestGatewayTime)}</div>
  `;
}

function renderZoneOverview(summaries) {
  const container = document.getElementById('zone-overview');

  container.innerHTML = summaries.map(summary => {
    const status = Number(summary.active_alerts) > 0 ? 'warning' : 'healthy';
    return `
      <article class="zone-card zone-${status}">
        <div class="zone-card-top">
          <h3>${summary.name}</h3>
          <span>${Number(summary.active_alerts) > 0 ? `${summary.active_alerts} alert(s)` : 'Healthy'}</span>
        </div>
        <div class="zone-metrics">
          <div><small>Avg Temp</small><strong>${formatMetric(summary.avg_temperature, '°F')}</strong></div>
          <div><small>Avg Humidity</small><strong>${formatMetric(summary.avg_humidity, '%RH')}</strong></div>
          <div><small>Reporting</small><strong>${summary.reporting_count}/${summary.sensor_count}</strong></div>
        </div>
        <p>Last update: ${formatRelativeTime(summary.last_recorded_at)}</p>
      </article>
    `;
  }).join('');
}

function renderOpsSummary(summaries) {
  const container = document.getElementById('ops-summary');
  const sensorCount = summaries.reduce((sum, zone) => sum + Number(zone.sensor_count || 0), 0);
  const activeAlerts = summaries.reduce((sum, zone) => sum + Number(zone.active_alerts || 0), 0);
  const reportingCount = summaries.reduce((sum, zone) => sum + Number(zone.reporting_count || 0), 0);

  container.innerHTML = `
    <div>
      <strong>${sensorCount}</strong>
      <span>Sensors</span>
    </div>
    <div>
      <strong>${reportingCount}</strong>
      <span>Reporting</span>
    </div>
    <div>
      <strong>${activeAlerts}</strong>
      <span>Alerts</span>
    </div>
  `;
}

function renderLiveSnapshot(summaries, alerts, readings) {
  const container = document.getElementById('live-snapshot');
  const sensorCount = summaries.reduce((sum, zone) => sum + Number(zone.sensor_count || 0), 0);
  const reportingCount = summaries.reduce((sum, zone) => sum + Number(zone.reporting_count || 0), 0);
  const missingCount = alerts.filter(alert => !alert.cleared_at && alert.alert_type === 'missing_data').length;
  const latestGatewayTime = getLatestGatewayTime(readings, summaries);

  container.innerHTML = `
    <article>
      <span>Zones monitored</span>
      <strong>${summaries.length}</strong>
      <p>${summaries.map(zone => zone.name).join(', ') || 'No zones loaded'}</p>
    </article>
    <article>
      <span>Sensors reporting</span>
      <strong>${reportingCount}/${sensorCount}</strong>
      <p>Each sensor is tied to a zone, surface type, and GPS coordinate.</p>
    </article>
    <article class="${missingCount > 0 ? 'snapshot-warning' : ''}">
      <span>Missing data alerts</span>
      <strong>${missingCount}</strong>
      <p>${missingCount > 0 ? 'Sensors have not sent recent readings.' : 'All sensors are recently reporting.'}</p>
    </article>
    <article>
      <span>Latest record</span>
      <strong>${formatRelativeTime(latestGatewayTime)}</strong>
      <p>Recent readings are visible in the Data section below.</p>
    </article>
  `;
}

function populateCsvZoneSelect() {
  const select = document.getElementById('csv-zone-select');
  const currentValue = select.value;
  select.innerHTML = `
    <option value="">Select export zone</option>
    <option value="all">All zones</option>
    ${allZones.map(zone => `<option value="${zone.id}">${zone.name}</option>`).join('')}
  `;
  select.value = currentValue || 'all';
}

function getReadingStats(readings, key) {
  const validReadings = readings
    .filter(reading => reading[key] !== null && reading[key] !== undefined)
    .map(reading => ({ value: Number(reading[key]), recorded_at: reading.recorded_at }))
    .filter(reading => Number.isFinite(reading.value));

  if (!validReadings.length) {
    return { latest: null, average: null, min: null, max: null, values: [] };
  }

  const latest = validReadings[0];
  const min = validReadings.reduce((lowest, reading) => reading.value < lowest.value ? reading : lowest, validReadings[0]);
  const max = validReadings.reduce((highest, reading) => reading.value > highest.value ? reading : highest, validReadings[0]);
  const average = validReadings.reduce((sum, reading) => sum + reading.value, 0) / validReadings.length;

  return {
    latest,
    average,
    min,
    max,
    values: validReadings.slice(0, 18).reverse().map(reading => reading.value)
  };
}

function renderSparkline(values) {
  if (!values.length) {
    return '<div class="sparkline empty-sparkline"></div>';
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const points = values.map((value, index) => {
    const x = values.length === 1 ? 100 : (index / (values.length - 1)) * 100;
    const y = 42 - ((value - min) / range) * 34;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  return `
    <svg class="sparkline" viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true">
      <polyline points="${points}"></polyline>
    </svg>
  `;
}

function renderMetricCard({ label, stats, suffix, tone }) {
  return `
    <article class="metric-card metric-${tone}">
      <div>
        <span>${label}</span>
        <strong>${formatMetric(stats.latest?.value?.toFixed(1), suffix)}</strong>
      </div>
      ${renderSparkline(stats.values)}
      <div class="minmax-grid">
        <p><small>Min</small><b>${formatMetric(stats.min?.value?.toFixed(1), suffix)}</b><em>${formatDateTime(stats.min?.recorded_at)}</em></p>
        <p><small>Max</small><b>${formatMetric(stats.max?.value?.toFixed(1), suffix)}</b><em>${formatDateTime(stats.max?.recorded_at)}</em></p>
        <p><small>Avg</small><b>${formatMetric(stats.average?.toFixed(1), suffix)}</b><em>Selected view</em></p>
      </div>
    </article>
  `;
}

function renderMetrics(readings, selectedSensorId) {
  const container = document.getElementById('metric-grid');

  if (!selectedSensorId || selectedSensorId === 'all') {
    container.innerHTML = `
      <article class="metric-card metric-empty">
        <div>
          <span>Sensor Trends</span>
          <strong>Select a sensor</strong>
        </div>
        <p class="empty-copy">Temperature and humidity plots are shown for the selected sensor so the trend is not mixed across different surfaces.</p>
      </article>
    `;
    return;
  }

  const tempStats = getReadingStats(readings, 'temperature');
  const humidityStats = getReadingStats(readings, 'humidity');

  if (!readings.length) {
    container.innerHTML = `
      <article class="metric-card metric-empty">
        <div>
          <span>Sensor Trends</span>
          <strong>—</strong>
        </div>
        <p class="empty-copy">No recent readings are available for this selected sensor yet.</p>
      </article>
    `;
    return;
  }

  container.innerHTML = `
    ${renderMetricCard({ label: 'Temperature', stats: tempStats, suffix: '°F', tone: 'temperature' })}
    ${renderMetricCard({ label: 'Humidity', stats: humidityStats, suffix: '%RH', tone: 'humidity' })}
  `;
}

function renderDetailPanel(readings, devices, selectedZone, selectedSensorId, alerts) {
  const panel = document.getElementById('detail-panel');
  const activeAlerts = alerts.filter(alert => !alert.cleared_at);

  if (!selectedZone || selectedSensorId === 'all') {
    panel.classList.add('is-hidden');
    panel.innerHTML = '';
    return;
  }

  if (selectedSensorId !== 'all') {
    const device = devices.find(item => String(item.id) === String(selectedSensorId));
    const latest = readings[0];

    if (!device) {
      panel.innerHTML = '<p class="empty-copy">No sensor selected.</p>';
      return;
    }

    const status = getDeviceStatus(device);
    panel.classList.remove('is-hidden');
    panel.innerHTML = `
      <div class="section-heading">
        <p class="section-kicker">Selected Sensor</p>
        <h2>${device.device_code}</h2>
      </div>
      <div class="status-pill status-${status}">${getStatusLabel(status)}</div>
      <dl class="detail-list">
        <div><dt>Zone</dt><dd>${selectedZone.name}</dd></div>
        <div><dt>Surface</dt><dd>${formatMetric(device.surface_type)}</dd></div>
        <div><dt>Coordinates</dt><dd>${formatMetric(device.latitude)}, ${formatMetric(device.longitude)}</dd></div>
        <div><dt>Latest Temp</dt><dd>${formatMetric(latest?.temperature, '°F')}</dd></div>
        <div><dt>Latest Humidity</dt><dd>${formatMetric(latest?.humidity, '%RH')}</dd></div>
        <div><dt>Last Seen</dt><dd>${formatRelativeTime(device.latest_recorded_at)}</dd></div>
      </dl>
    `;
    return;
  }

  panel.innerHTML = `
    <div class="section-heading">
      <p class="section-kicker">Selected Zone</p>
      <h2>${selectedZone.name}</h2>
    </div>
    <div class="zone-health-row">
      <span>${devices.length} sensors</span>
      <span>${activeAlerts.length} active alerts</span>
    </div>
    <dl class="detail-list">
      <div><dt>Surfaces</dt><dd>${[...new Set(devices.map(device => device.surface_type).filter(Boolean))].join(', ') || '—'}</dd></div>
      <div><dt>Center</dt><dd>${selectedZone.center_latitude}, ${selectedZone.center_longitude}</dd></div>
      <div><dt>Last Seen</dt><dd>${formatRelativeTime(getLatestGatewayTime(readings, [zoneSummaries.find(zone => String(zone.id) === String(selectedZone.id))].filter(Boolean)))}</dd></div>
    </dl>
  `;
}

function renderAlerts(alerts) {
  const container = document.getElementById('alerts-list');
  const toggleButton = document.getElementById('toggle-alerts');
  const activeCount = alerts.filter(alert => !alert.cleared_at).length;

  toggleButton.textContent = container.classList.contains('is-collapsed')
    ? `Show alerts (${activeCount})`
    : 'Hide alerts';

  if (!alerts.length) {
    container.innerHTML = `
      <div class="alert-empty">
        <strong>All clear</strong>
        <span>No active warnings in the selected view.</span>
      </div>
    `;
    return;
  }

  container.innerHTML = alerts.map(alert => `
    <article class="alert-card alert-${alert.alert_type}">
      <div>
        <strong>${alert.device_code}</strong>
        <span>${alert.alert_type.replaceAll('_', ' ')}</span>
      </div>
      <p>${alert.message}</p>
      <small>${formatRelativeTime(alert.last_seen_at)} · ${alert.zone_name}</small>
    </article>
  `).join('');
}

function renderTable(readings) {
  const body = document.getElementById('readings-body');
  document.getElementById('readings-count').textContent = `${readings.length} recent records ready to view`;

  if (!readings.length) {
    body.innerHTML = '<tr><td colspan="11">No readings available for this selection.</td></tr>';
    return;
  }

  body.innerHTML = readings.map(reading => {
    const status = getAlertStatus(reading.active_alert_types || [], true);

    return `
      <tr>
        <td><span class="table-status table-${status}">${status}</span></td>
        <td>${reading.device_code}</td>
        <td>${reading.zone_name}</td>
        <td>${formatMetric(reading.surface_type)}</td>
        <td>${formatMetric(reading.length)}</td>
        <td>${formatMetric(reading.temperature, '°F')}</td>
        <td>${formatMetric(reading.humidity, '%RH')}</td>
        <td>${formatMetric(reading.voltage, 'V')}</td>
        <td>${formatMetric(reading.rssi)}</td>
        <td>${formatMetric(reading.snr)}</td>
        <td>${formatDateTime(reading.recorded_at)}</td>
      </tr>
    `;
  }).join('');
}

function populateZoneSelect() {
  const select = document.getElementById('zone-select');
  select.innerHTML = `
    <option value="">Select a zone</option>
    ${allZones.map(zone => `<option value="${zone.id}">${zone.name}</option>`).join('')}
  `;
}

function populateSensorSelect(devices) {
  const select = document.getElementById('sensor-select');
  select.innerHTML = `
    <option value="">Select a sensor</option>
    <option value="all">All sensors in selected zone</option>
    ${devices.map(device => `<option value="${device.id}">${device.device_code} · ${device.surface_type || 'Surface TBD'}</option>`).join('')}
  `;
}

async function fetchJson(url) {
  if (IS_STATIC_DEMO && url.startsWith('/api/')) {
    return fetchDemoJson(url);
  }

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }

  return response.json();
}

function fetchDemoJson(url) {
  const demo = window.CLEANCAMPUS_DEMO;
  const parsedUrl = new URL(url, window.location.origin);
  const query = parsedUrl.searchParams;
  const path = parsedUrl.pathname;

  if (!demo) {
    throw new Error('Demo data is not available.');
  }

  if (path === '/api/zones') {
    return Promise.resolve(demo.zones);
  }

  if (path === '/api/zone-summaries') {
    return Promise.resolve(demo.zoneSummaries);
  }

  if (path === '/api/devices') {
    return Promise.resolve(demo.filterDemoByQuery(demo.devices, query));
  }

  if (path === '/api/alerts') {
    return Promise.resolve(demo.filterDemoByQuery(demo.alerts, query));
  }

  if (path === '/api/readings') {
    return Promise.resolve(demo.filterDemoByQuery(demo.readings, query));
  }

  throw new Error(`Demo route not found: ${path}`);
}

function renderConnectionError(error) {
  const message = error?.message || 'Unable to connect to the backend API.';
  const zoneSelect = document.getElementById('zone-select');
  const sensorSelect = document.getElementById('sensor-select');
  const snapshot = document.getElementById('live-snapshot');
  const criticalStrip = document.getElementById('critical-strip');
  const readingsBody = document.getElementById('readings-body');

  zoneSelect.innerHTML = '<option value="">API connection failed</option>';
  sensorSelect.innerHTML = '<option value="">API connection failed</option>';
  snapshot.innerHTML = `
    <article class="snapshot-warning">
      <span>Dashboard connection</span>
      <strong>Offline</strong>
      <p>The frontend loaded, but it could not reach the backend API. Open the app from http://localhost:3000 or deploy the matching backend/frontend files.</p>
    </article>
    <article>
      <span>Expected API</span>
      <strong>/api/zones</strong>
      <p>This route must return zone data before the dropdowns, map, alerts, and readings can populate.</p>
    </article>
    <article>
      <span>Error detail</span>
      <strong>Failed</strong>
      <p>${message}</p>
    </article>
    <article>
      <span>Next check</span>
      <strong>Server</strong>
      <p>Make sure PM2 is running the backend and refresh the browser after the server is online.</p>
    </article>
  `;
  criticalStrip.className = 'critical-strip critical-active';
  criticalStrip.innerHTML = `
    <div>
      <strong>Dashboard API unavailable</strong>
      <span>${message}</span>
    </div>
  `;
  readingsBody.innerHTML = '<tr><td colspan="10">Backend API is not reachable, so readings cannot be displayed.</td></tr>';
}

async function loadZoneDevices(zoneId) {
  const devices = await fetchJson(`/api/devices?zone_id=${zoneId}`);
  currentDevices = devices;
  populateSensorSelect(devices);
  return devices;
}

function buildQueryParams({ zoneId, sensorId, limit }) {
  const params = new URLSearchParams({ limit: String(limit) });

  if (zoneId) {
    params.set('zone_id', zoneId);
  }

  if (sensorId && sensorId !== 'all') {
    params.set('sensor_id', sensorId);
  }

  return params;
}

async function loadDashboardOnce() {
  const requestId = ++dashboardRequestId;

  if (!allZones.length) {
    allZones = await fetchJson('/api/zones');
    if (requestId !== dashboardRequestId) return;
    populateZoneSelect();
    populateCsvZoneSelect();
  }

  zoneSummaries = await fetchJson('/api/zone-summaries');
  if (requestId !== dashboardRequestId) return;
  renderZoneOverview(zoneSummaries);
  renderOpsSummary(zoneSummaries);

  const zoneSelect = document.getElementById('zone-select');
  const sensorSelect = document.getElementById('sensor-select');
  const tableLimitSelect = document.getElementById('table-limit-select');
  const zoneId = zoneSelect.value;
  const selectedZone = allZones.find(zone => String(zone.id) === String(zoneId));

  if (!zoneId) {
    currentDevices = await fetchJson('/api/devices');
    if (requestId !== dashboardRequestId) return;
    populateSensorSelect([]);
  } else if (!currentDevices.length || !currentDevices.every(device => String(device.zone_id) === String(zoneId))) {
    await loadZoneDevices(zoneId);
    if (requestId !== dashboardRequestId) return;
  }

  const sensorId = zoneId ? (sensorSelect.value || 'all') : 'all';
  const tableLimit = tableLimitSelect.value || '25';
  const tableParams = buildQueryParams({ zoneId, sensorId, limit: tableLimit });
  const trendParams = buildQueryParams({ zoneId, sensorId, limit: 60 });

  const alertsUrl = zoneId
    ? `/api/alerts?${sensorId === 'all' ? `zone_id=${zoneId}&limit=100` : `zone_id=${zoneId}&sensor_id=${sensorId}&limit=100`}`
    : '/api/alerts?limit=100';

  const [tableReadings, trendReadings, alerts, globalAlerts] = await Promise.all([
    fetchJson(`/api/readings?${tableParams.toString()}`),
    fetchJson(`/api/readings?${trendParams.toString()}`),
    fetchJson(alertsUrl),
    fetchJson('/api/alerts?limit=100')
  ]);

  if (requestId !== dashboardRequestId) return;

  currentReadings = tableReadings;
  currentAlerts = alerts;

  renderCriticalStrip(globalAlerts, trendReadings);
  renderLiveSnapshot(zoneSummaries, globalAlerts, trendReadings);
  renderMetrics(trendReadings, sensorId);
  renderDetailPanel(trendReadings, currentDevices, selectedZone, sensorId, alerts);
  renderAlerts(alerts);
  renderTable(tableReadings);
  renderMap(currentDevices, selectedZone, sensorId);
  document.getElementById('last-refresh').textContent = `Updated ${new Date().toLocaleTimeString()}`;
}

async function loadDashboard() {
  if (dashboardLoadPromise) {
    dashboardLoadQueued = true;
    return dashboardLoadPromise;
  }

  dashboardLoadPromise = (async () => {
    do {
      dashboardLoadQueued = false;
      await loadDashboardOnce();
    } while (dashboardLoadQueued);
  })();

  try {
    await dashboardLoadPromise;
  } finally {
    dashboardLoadPromise = null;
  }
}

async function handleZoneChange() {
  const zoneId = document.getElementById('zone-select').value;
  const csvZoneSelect = document.getElementById('csv-zone-select');

  if (zoneId) {
    await loadZoneDevices(zoneId);
    if (document.getElementById('zone-select').value !== zoneId) return;
    document.getElementById('sensor-select').value = '';
    csvZoneSelect.value = zoneId;
  } else {
    currentDevices = [];
    populateSensorSelect([]);
    csvZoneSelect.value = 'all';
  }
  await loadDashboard();
}

function handleCsvDownload() {
  const dashboardZoneId = document.getElementById('zone-select').value;
  const dashboardSensorId = document.getElementById('sensor-select').value || 'all';
  const selectedExportZoneId = document.getElementById('csv-zone-select').value;
  const exportZoneId = selectedExportZoneId || dashboardZoneId || 'all';
  const rangeDays = document.getElementById('csv-range-select').value || 'all';
  const params = new URLSearchParams({ limit: '5000' });

  if (exportZoneId !== 'all') {
    params.set('zone_id', exportZoneId);
  }

  if (rangeDays !== 'all') {
    params.set('range_days', rangeDays);
  }

  if (
    exportZoneId !== 'all'
    && dashboardZoneId
    && String(exportZoneId) === String(dashboardZoneId)
    && dashboardSensorId !== 'all'
    && dashboardSensorId !== ''
  ) {
    params.set('sensor_id', dashboardSensorId);
  }

  if (IS_STATIC_DEMO) {
    downloadDemoCsv(params);
    return;
  }

  window.location.href = `/api/readings/export.csv?${params.toString()}`;
}

function escapeCsv(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function downloadDemoCsv(params) {
  const demo = window.CLEANCAMPUS_DEMO;
  const rows = demo.filterDemoByQuery(demo.readings, params);
  const headers = ['device_code', 'zone_name', 'surface_type', 'length', 'temperature', 'humidity', 'voltage', 'rssi', 'snr', 'recorded_at'];
  const csv = [
    headers.join(','),
    ...rows.map(row => headers.map(header => escapeCsv(row[header])).join(','))
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');

  link.href = URL.createObjectURL(blob);
  link.download = 'cleancampus-demo-readings.csv';
  link.click();
  URL.revokeObjectURL(link.href);
}

function toggleReadingsTable() {
  const tableWrap = document.getElementById('readings-table-wrap');
  const button = document.getElementById('toggle-readings');
  tableWrap.classList.toggle('is-collapsed');
  button.textContent = tableWrap.classList.contains('is-collapsed')
    ? 'Show recent activity'
    : 'Hide recent activity';
}

function openReadingsTable() {
  const tableWrap = document.getElementById('readings-table-wrap');
  const button = document.getElementById('toggle-readings');
  tableWrap.classList.remove('is-collapsed');
  button.textContent = 'Hide recent activity';
}

function handleDataNavigation() {
  openReadingsTable();
  document.getElementById('data-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function toggleAlertsPanel() {
  const alertsList = document.getElementById('alerts-list');
  const button = document.getElementById('toggle-alerts');
  alertsList.classList.toggle('is-collapsed');
  button.textContent = alertsList.classList.contains('is-collapsed') ? 'Show alerts' : 'Hide alerts';
}

function toggleMapExpanded() {
  const stage = document.getElementById('map-section');
  const button = document.getElementById('map-expand-button');
  stage.classList.toggle('map-expanded');
  button.textContent = stage.classList.contains('map-expanded') ? 'Exit full map' : 'Expand map';

  setTimeout(() => {
    map?.invalidateSize();
  }, 250);
}

async function initializeDashboard() {
  allZones = await fetchJson('/api/zones');
  populateZoneSelect();
  populateCsvZoneSelect();
  populateSensorSelect([]);
  await loadDashboard();

  document.getElementById('zone-select').addEventListener('change', handleZoneChange);
  document.getElementById('sensor-select').addEventListener('change', loadDashboard);
  document.getElementById('table-limit-select').addEventListener('change', loadDashboard);
  document.getElementById('download-csv').addEventListener('click', handleCsvDownload);
  document.getElementById('toggle-readings').addEventListener('click', toggleReadingsTable);
  document.getElementById('toggle-alerts').addEventListener('click', toggleAlertsPanel);
  document.getElementById('map-expand-button').addEventListener('click', toggleMapExpanded);
  document.querySelectorAll('[data-open-data]').forEach(link => {
    link.addEventListener('click', event => {
      event.preventDefault();
      handleDataNavigation();
    });
  });

  setInterval(loadDashboard, DASHBOARD_REFRESH_MS);
}

initializeDashboard().catch(error => {
  console.error('Dashboard initialization error:', error);
  renderConnectionError(error);
});
