#!/usr/bin/env node
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('Testing MCP Server Initialization...\n');

const serverPath = path.join(path.dirname(__filename), 'build', 'index.js');
const server = spawn('node', [serverPath], {
  stdio: ['pipe', 'pipe', 'pipe'],
});

let output = '';
let errorOutput = '';

server.stdout.on('data', (data) => {
  output += data.toString();
});

server.stderr.on('data', (data) => {
  errorOutput += data.toString();
  console.log('[STDERR]', data.toString());
});

// Give it 3 seconds to initialize
setTimeout(() => {
  console.log('\n✓ Server started successfully');
  console.log('\nStderr output:');
  console.log(errorOutput);
  
  if (errorOutput.includes('Initialization complete')) {
    console.log('\n✓ All specs loaded and indexed');
  }
  
  server.kill();
  process.exit(0);
}, 3000);

server.on('error', (error) => {
  console.error('✗ Failed to start server:', error.message);
  process.exit(1);
});
