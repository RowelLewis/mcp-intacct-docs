#!/usr/bin/env node

/**
 * Azure App Service Cleanup Script (cross-platform)
 *
 * Destroys all Azure resources created by deploy-setup.js:
 * - Web App
 * - App Service Plan
 * - Resource Group
 *
 * ⚠️  This is destructive and cannot be undone!
 *
 * Usage: node scripts/deploy-clean.js <resource-group>
 * Example: node scripts/deploy-clean.js my-app-rg
 *
 * Requires: Azure CLI installed and logged in
 */

import { execSync } from 'child_process';
import { createInterface } from 'readline';

const args = process.argv.slice(2);
const resourceGroup = args[0];

if (!resourceGroup) {
  console.error('Usage: node scripts/deploy-clean.js <resource-group>');
  console.error('Example: node scripts/deploy-clean.js my-app-rg');
  process.exit(1);
}

function azCmd(cmd) {
  try {
    const result = execSync(cmd, {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe']
    });
    return result.trim();
  } catch (err) {
    console.error('❌ Azure CLI error:', err.message);
    process.exit(1);
  }
}

// Confirmation prompt
const rl = createInterface({
  input: process.stdin,
  output: process.stdout
});

console.log(`\n⚠️  WARNING: This will DELETE all resources in: ${resourceGroup}`);
console.log(`\nThis includes:`);
console.log(`  - Web App`);
console.log(`  - App Service Plan`);
console.log(`  - Resource Group`);
console.log(`\nThis action cannot be undone!\n`);

rl.question('Type the resource group name to confirm deletion: ', (answer) => {
  rl.close();

  if (answer !== resourceGroup) {
    console.log('\n❌ Confirmation mismatch. Aborted.');
    process.exit(1);
  }

  console.log(`\n🗑️  Deleting resource group: ${resourceGroup}...`);
  try {
    azCmd(`az group delete --name ${resourceGroup} --yes --no-wait`);
    console.log(`✓ Resource group deletion started (may take a few minutes)`);
    console.log(`\nCheck status: az group show --name ${resourceGroup}`);
  } catch (err) {
    if (err.message.includes('not found')) {
      console.log(`✓ Resource group not found (already deleted)`);
    } else {
      throw err;
    }
  }

  console.log(`\n✅ Cleanup initiated\n`);
});
