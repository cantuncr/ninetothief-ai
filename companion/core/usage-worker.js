// Runs core/usage.js off the main thread (the first scan of a busy week can take seconds). Keeps its file cache.
'use strict';
const { parentPort } = require('worker_threads');
const usage = require('./usage');
parentPort.on('message', async m => { try { parentPort.postMessage({ id: m.id, ok: await usage.summary({ home: m.home, env: m.env }) }); } catch (e) { parentPort.postMessage({ id: m.id, error: e.message }); } });
