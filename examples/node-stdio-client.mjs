#!/usr/bin/env node
// Minimal example: spawn the MCP server via Docker and talk stdio.
// Requires: Docker available, image ghcr.io/your-org/mcp-intacct-doc-server:latest

import { spawn } from 'child_process';

const proc = spawn('docker', ['run', '-i', 'ghcr.io/your-org/mcp-intacct-doc-server:latest'], {
  stdio: ['pipe', 'pipe', 'inherit'],
});

proc.stdout.on('data', (data) => {
  process.stdout.write(data);
});

proc.stdin.write('"hello"\n'); // replace with your MCP client protocol frames

setTimeout(() => {
  proc.kill('SIGTERM');
}, 3000);
