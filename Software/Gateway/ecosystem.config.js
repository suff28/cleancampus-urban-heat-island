require('dotenv').config();

const deployPath = process.env.DEPLOY_PATH || '/var/www/cleancampus';

module.exports = {
    apps: [{
        name: 'lora-gateway',
        script: './app.js',
        cwd: __dirname,
        watch: false,
        autostart: true,
        max_restarts: 16,
        min_uptime: 10000,
        restart_delay: 4000,
        env: {
            ...process.env
        },
        env_development: {
            NODE_ENV: 'development',
            PORT_PATH: '/dev/ttyACM0'
        },
        env_production: {
            NODE_ENV: 'production'
        }
    }],

    deploy: {
        production: {
            key: process.env.DEPLOY_KEY,
            user: process.env.DEPLOY_USER,
            host: [process.env.DEPLOY_HOST1, process.env.DEPLOY_HOST2, process.env.DEPLOY_HOST3],
            ssh_options: [`Port=${process.env.DEPLOY_PORT}`],
            ref: 'origin/main',
            repo: process.env.DEPLOY_REPO || 'git@github.com:YOUR_USERNAME/YOUR_REPOSITORY.git',
            path: deployPath,
            'post-deploy': `cd ${deployPath}/current/Software/Gateway && npm install && npm run start`
        }
    }
};
