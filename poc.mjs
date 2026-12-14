// One GET for a product that exists, one for a product that does not, one more for the first.
// A fresh server process for each server file. Usage: node poc.mjs
import { spawn } from 'node:child_process';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = '4000';
const targets = [
  ['AngularAppEngine on node:http (src/server.engine.ts)', 'dist/engine/server/server.mjs'],
  ['AngularNodeAppEngine + Express (src/server.ts, as generated)', 'dist/app/server/server.mjs'],
];

const get = (path) =>
  new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path, agent: false, headers: { host: 'localhost' } }, (res) => {
      let ended = false;
      res.resume();
      res.on('end', () => {
        ended = true;
        resolve(`HTTP ${res.statusCode}`);
      });
      // The server can die after the status line and before the end of the body.
      res.on('close', () => !ended && resolve(`HTTP ${res.statusCode}, cut`));
      res.on('error', () => {});
    });
    req.on('error', (e) => resolve(`no response (${e.code})`));
    req.setTimeout(6000, () => {
      resolve('no response in 6 s');
      req.destroy();
    });
    req.end();
  });

console.log(`node ${process.version}\n`);
for (const [label, serverFile] of targets) {
  let log = '';
  let exited = null;
  const server = spawn(process.execPath, [serverFile], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NODE_ENV: 'production', PORT },
  });
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  server.on('exit', (code) => (exited = code));
  for (let i = 0; i < 300 && !/listening on/.test(log) && exited === null; i++) await sleep(25);

  console.log(label);
  for (const path of ['/shop/1', '/shop/999', '/shop/1']) {
    const result = await get(path);
    await sleep(400);
    console.log(`  GET ${path.padEnd(9)} -> ${result.padEnd(26)} process: ${exited === null ? 'alive' : `EXITED with code ${exited}`}`);
  }
  const errors = log
    .split('\n')
    .filter((l) => /^(ERROR |uncaughtException |TypeError|An error occurred while destroying)/.test(l))
    .map((l) => l.trim());
  console.log(`  log: ${[...new Set(errors)].join(' | ') || '(no error)'}\n`);
  if (exited === null) {
    server.kill();
    await new Promise((r) => server.once('exit', r));
  }
}
