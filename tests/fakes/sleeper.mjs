#!/usr/bin/env node
// A pretend AI program that starts a child of its own and never answers: a time-out must stop both.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const child = spawn('sleep', ['30'], { stdio: 'ignore' });
fs.writeFileSync(process.argv[2], String(child.pid));
setInterval(() => {}, 1000);
