'use strict';
/*
 * Preloaded (node -r) by the scan tests: any attempt to reach the network throws, so a scan that still prints the right
 * thing is a scan that made no request. It also logs every file the process opens by path (SCAN_OPEN_LOG), so a test can
 * show that a .env file was never even opened, not just never shown.
 */
const fail = (what) => () => {
  throw new Error(`NETWORK: ${what} was called`);
};

globalThis.fetch = fail('fetch');
for (const name of ['http', 'https']) {
  const mod = require(`node:${name}`);
  mod.request = fail(`${name}.request`);
  mod.get = fail(`${name}.get`);
}
const net = require('node:net');
net.connect = net.createConnection = fail('net.connect');
net.Socket.prototype.connect = fail('Socket.connect');
require('node:tls').connect = fail('tls.connect');
require('node:dgram').createSocket = fail('dgram.createSocket');
const dns = require('node:dns');
for (const k of ['lookup', 'resolve', 'resolve4', 'resolve6', 'resolveTxt', 'resolveAny']) dns[k] = fail(`dns.${k}`);
for (const k of ['lookup', 'resolve', 'resolve4', 'resolve6']) dns.promises[k] = fail(`dns.promises.${k}`);

const fs = require('node:fs');
const log = process.env.SCAN_OPEN_LOG;
if (log) {
  // Opened once, before the patches, and written with writeSync (unpatched): on Node 18 appendFileSync goes through
  // the patched openSync, which would note its own write forever.
  const fd = fs.openSync(log, 'a');
  const note = (p) => {
    if (typeof p === 'string' || p instanceof URL || Buffer.isBuffer(p)) fs.writeSync(fd, `${String(p instanceof URL ? p.pathname : p)}\n`);
  };
  for (const name of ['readFileSync', 'openSync', 'createReadStream', 'readFile', 'open']) {
    const original = fs[name];
    fs[name] = function (p, ...rest) {
      note(p);
      return original.call(this, p, ...rest);
    };
  }
  for (const name of ['readFile', 'open']) {
    const original = fs.promises[name];
    fs.promises[name] = function (p, ...rest) {
      note(p);
      return original.call(this, p, ...rest);
    };
  }
}
