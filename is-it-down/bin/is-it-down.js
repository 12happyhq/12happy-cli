#!/usr/bin/env node
import { run } from '../index.js';

run(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    process.stderr.write(`is-it-down: ${error?.message ?? error}\n`);
    process.exitCode = 2;
  },
);
