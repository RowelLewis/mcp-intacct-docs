#!/usr/bin/env node

/**
 * Azure App Service Logs Script (cross-platform)
 *
 * Streams live logs from App Service
 *
 * Usage: node scripts/deploy-logs.js <app-name> [resource-group]
 * Example: node scripts/deploy-logs.js my-app my-app-rg
 *
 * Requires: Azure CLI installed and logged in
 */

import { execSync } from 'child_process';

const args = process.argv.slice(2);
const appName = args[0] || 'mcp-intacct-doc-server';
const resourceGroup = args[1] || `${appName}-rg`;

console.log(`\n📝 Streaming logs from ${appName}...\n`);
console.log(`Press Ctrl+C to stop\n`);

try {
  execSync(`az webapp log tail --name ${appName} --resource-group ${resourceGroup}`, {
    stdio: 'inherit'
  });
} catch (err) {
  if (err.status === 2 || err.message.includes('SIGINT')) {
    console.log(`\n\n✓ Stopped`);
  } else {
    console.error('❌ Error:', err.message);
    process.exit(1);
  }
}
