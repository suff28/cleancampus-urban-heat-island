/**
 * Copyright 2026, Bora Eryilmaz
 */

const {SerialPort} = require('serialport');
const port = new SerialPort({
    path: process.env.PORT_PATH,
    baudRate: parseInt(process.env.BAUD_RATE, 10),
});

const fs = require('fs');
const dataLogStream  = fs.createWriteStream('/var/log/gateway/app-data.log',  {flags: 'a'});
const infoLogStream  = fs.createWriteStream('/var/log/gateway/app-info.log',  {flags: 'a'});
const errorLogStream = fs.createWriteStream('/var/log/gateway/app-error.log', {flags: 'a'});

const {ReadlineParser} = require('@serialport/parser-readline');
const parser = port.pipe(new ReadlineParser({delimiter: '\r\n'}));

let queue = [];
let processing = false;

port.on('open', () => {
    log('info', 'Serial port opened');
});

port.on('close', () => {
    log('info', `Serial port closed`);
    process.exit(1); // PM2 can restart.
});

port.on('error', (err) => {
    log('error', `Serial port error: ${err.message}`);
});

parser.on('data', (line) => {
    // Expects '+RCV= ... \r\n'.
    if (line.startsWith('+RCV=')) {
        log('data', line);
    } else {
        log('info', `Unexpected line: ${line}`);
        return;
    }

    const data = parseRCV(line);
    if (!data) {
        log('error', `Parse failed: ${line}`);
        return;
    }

    queue.push(data);
    processQueue();
});

async function processQueue() {
    if (processing) {
        return;
    }
    processing = true;

    while (queue.length > 0) {
        const data = queue.shift();
        const maxRetries = 3;
        let msg = null;

        for (let i = 1; i <= maxRetries; i++) {
            try {
                await sendToAPI(data);
                msg = null;
                break;
            } catch (err) {
                msg = err.message;
                log(`info`, `Attempt ${i}/${maxRetries} to send data`);

                if (i < maxRetries) {
                    await new Promise(r => setTimeout(r, 1000*i));
                }
            }
        }

        if (msg) {
            log(`error`, `Request failed: ${msg}`);
        }
    }

    processing = false;
}

parser.on('error', (err) => {
    log('error', `Parser error: ${err.message}`);
});

process.on('SIGINT', () => {
    log('error', 'Shutting down');

    port.close();

    dataLogStream.end();
    infoLogStream.end();
    errorLogStream.end();

    process.exit(0);
});


function log(level, message) {
    switch (level) {
    case 'data':
        dataLogStream.write(`${new Date().toISOString()} [${level}] ${message}\n`);
        break;
    case 'info':
        infoLogStream.write(`${new Date().toISOString()} [${level}] ${message}\n`);
        break;
    case 'error':
        errorLogStream.write(`${new Date().toISOString()} [${level}] ${message}\n`);
        break;
    }
}

function parseRCV(line) {
    const pattern = /^\+RCV=(\d+),(\d+),T:(-?\d+\.?\d*) H:(\d+\.?\d*) V:(\d+\.?\d*),(-?\d+),(-?\d+)$/;
    const match = line.match(pattern);

    if (!match) {
        return null;
    }

    const data = {
        address: parseInt(match[1], 10),
        length: parseInt(match[2], 10),
        temperature: 32.0 + 1.8 * parseFloat(match[3]), // C --> F
        humidity: parseFloat(match[4]), // %RH
        voltage: parseFloat(match[5]),  // V
        rssi: parseInt(match[6], 10),
        snr: parseInt(match[7], 10),
        timestamp: new Date().toISOString()
    };

    return data;
}

async function sendToAPI(data) {
    const url = `${process.env.API_URL}/api/readings`;
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${process.env.API_KEY}`,
        },
        signal: AbortSignal.timeout(10000), // 10 seconds
        body: JSON.stringify(data),
    });

    const text = await response.text();

    if (!response.ok) {
        log('error', `HTTP ${response.status}: ${text}`);
        throw new Error(`HTTP ${response.status}: ${text}`);
    }

    return text;
}
