# Urban Heat Island / CleanCampus

Boston University research project for monitoring urban heat island conditions using IoT sensors, PostgreSQL, a Node.js backend, and a web dashboard.

## Overview

CleanCampus collects environmental readings from distributed campus sensors and displays them through a live dashboard. The system supports zone-based monitoring, sensor health checks, alerts, map visualization, and CSV export for research analysis.

This work supported BU's Urban Heat Island research and was presented and published as part of the ACSP 2026 project, "Beyond Disciplinary Comfort Zones in Planning: Experiential Urban Environmental Sensing Project."

## My Contributions

- Designed normalized PostgreSQL tables for sensors, gateways, zones, sensor locations, readings, and alert states.
- Built Node.js/Express REST APIs for receiving sensor readings, validating API keys, storing data, and serving dashboard queries.
- Optimized backend queries and indexes so dashboard refreshes only fetch bounded, relevant sensor data.
- Developed the frontend dashboard with Leaflet maps, zone/sensor filters, alerts, trend views, and CSV export.
- Configured PM2/nginx/DigitalOcean deployment workflows using environment-based configuration.

## Tech Stack

- Backend: Node.js, Express.js
- Database: PostgreSQL
- Frontend: HTML, CSS, JavaScript, Leaflet
- Deployment: PM2, nginx, DigitalOcean
- Data format: JSON sensor payloads and CSV exports

## Sensor Data

The backend accepts secured JSON readings with fields such as:

```json
{
  "address": 201,
  "length": 32,
  "temperature": 82.4,
  "humidity": 44.1,
  "voltage": 3.28,
  "rssi": -78,
  "snr": 10,
  "timestamp": "2026-08-11T23:37:25Z"
}
```

## Project Structure

```text
Hardware/                 Circuit, enclosure, and firmware files
Software/Backend/         Node.js API, migrations, PM2 config
Software/Frontend/        Dashboard UI
Software/Gateway/         Gateway-side software
```

## Security Note

Real environment variables, API keys, database passwords, and deployment credentials are intentionally excluded. Use `.env.example` files as templates for local setup.
