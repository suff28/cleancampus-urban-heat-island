require('dotenv').config();

const deployHost = process.env.PM2_DEPLOY_HOST || 'YOUR_SERVER_HOST';
const deployKey = process.env.PM2_DEPLOY_KEY || '~/.ssh/id_ed25519';
const deployPort = process.env.PM2_DEPLOY_PORT || '22';
const deployRepo = process.env.PM2_DEPLOY_REPO || 'git@github.com:YOUR_USERNAME/YOUR_REPOSITORY.git';
const deployPath = process.env.PM2_DEPLOY_PATH || '/var/www/cleancampus';

const sharedEnv = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: process.env.PORT || 3000,
  PGUSER: process.env.PGUSER || 'ubuntu',
  PGHOST: process.env.PGHOST || 'localhost',
  PGDATABASE: process.env.PGDATABASE || 'iot_demo',
  PGPASSWORD: process.env.PGPASSWORD || '',
  PGPORT: process.env.PGPORT || 5432,
  SENSOR_API_KEY: process.env.SENSOR_API_KEY || '',
  SENSOR_SILENCE_MINUTES: process.env.SENSOR_SILENCE_MINUTES || 10,
  TEMP_MIN_THRESHOLD: process.env.TEMP_MIN_THRESHOLD || 0,
  TEMP_MAX_THRESHOLD: process.env.TEMP_MAX_THRESHOLD || 120,
  HUMIDITY_MIN_THRESHOLD: process.env.HUMIDITY_MIN_THRESHOLD || 0,
  HUMIDITY_MAX_THRESHOLD: process.env.HUMIDITY_MAX_THRESHOLD || 100,
};

module.exports = {
  apps: [{
    name: 'urban-heat-backend',
    script: 'app.js',
    cwd: __dirname,
    autostart: true,
    watch: false,
    env: sharedEnv,
    env_development: {
      ...sharedEnv,
      NODE_ENV: 'development',
    },
    env_production: {
      ...sharedEnv,
      NODE_ENV: 'production',
    }
  }],

  deploy: {
    production: {
      key: deployKey,
      user: process.env.PM2_DEPLOY_USER || 'ubuntu',
      host: [deployHost],
      ssh_options: [`Port=${deployPort}`],
      ref: 'origin/main',
      repo: deployRepo,
      path: deployPath,
      'post-setup': `mkdir -p ${deployPath}/shared/logs`,
      'post-deploy': `ln -nfs ${deployPath}/shared/.env ${deployPath}/current/Software/Backend/.env && cd ${deployPath}/current/Software/Backend && npm install && pm2 startOrRestart ecosystem.config.js --env production`
    }
  }
};
