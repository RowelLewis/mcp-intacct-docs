#!/usr/bin/env node

/**
 * Azure App Service Setup Script (cross-platform)
 *
 * Creates initial Azure resources:
 * - Resource group
 * - App Service Plan (Free tier)
 * - Web App (Node.js runtime)
 *
 * Usage: node scripts/deploy-setup.js <app-name> [region] [resource-group]
 * Example: node scripts/deploy-setup.js my-app eastus my-app-rg
 *
 * Requires: Azure CLI installed and logged in (az login)
 */

import { execSync } from 'child_process';
import { resolve } from 'path';
import { readFileSync } from 'fs';

const args = process.argv.slice(2);

// Parse arguments
const appName = args[0] || 'mcp-intacct-doc-server';
const region = args[1] || 'eastus';
const resourceGroup = args[2] || `${appName}-rg`;

// Validate
if (!appName || appName.length < 3 || !/^[a-z0-9-]+$/.test(appName)) {
  console.error('❌ Invalid app name. Use lowercase letters, numbers, and hyphens only.');
  console.error('   Example: mcp-intacct-doc-server or my-app-v1');
  process.exit(1);
}

// Helper to run Azure CLI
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

// Step 1: Check Azure CLI
console.log('🔍 Checking Azure CLI...');
try {
  azCmd('az --version');
  console.log('✓ Azure CLI found');
} catch {
  console.error('❌ Azure CLI not found. Install it: https://learn.microsoft.com/en-us/cli/azure/install-azure-cli');
  process.exit(1);
}

// Step 2: Check login
console.log('🔍 Checking Azure login...');
try {
  azCmd('az account show');
  console.log('✓ Logged in to Azure');
} catch {
  console.error('❌ Not logged in. Run: az login');
  process.exit(1);
}

// Step 3: Create resource group
console.log(`\n📦 Creating resource group: ${resourceGroup} (${region})`);
try {
  azCmd(`az group create --name ${resourceGroup} --location ${region}`);
  console.log(`✓ Resource group created`);
} catch (err) {
  if (err.message.includes('already exists')) {
    console.log(`✓ Resource group already exists`);
  } else {
    throw err;
  }
}

// Step 4: Create App Service Plan (Free tier)
const planName = `${appName}-plan`;
console.log(`\n📋 Creating App Service Plan: ${planName} (Free tier)`);
try {
  azCmd(`az appservice plan create --name ${planName} --resource-group ${resourceGroup} --sku FREE --is-linux`);
  console.log(`✓ App Service Plan created`);
} catch (err) {
  if (err.message.includes('already exists')) {
    console.log(`✓ App Service Plan already exists`);
  } else {
    throw err;
  }
}

// Step 5: Create Web App
console.log(`\n🚀 Creating Web App: ${appName} (Node.js 20)`);
try {
  azCmd(`az webapp create --name ${appName} --resource-group ${resourceGroup} --plan ${planName} --runtime "NODE|20-lts"`);
  console.log(`✓ Web App created`);
} catch (err) {
  if (err.message.includes('already exists')) {
    console.log(`✓ Web App already exists`);
  } else {
    throw err;
  }
}

// Step 6: Configure app settings (environment variables)
console.log(`\n⚙️  Configuring app settings...`);
const appSettings = [
  'SPEC_DIR=/app/data/sage-intacct-rest-api',
  'TRANSPORT=http',
  'HTTP_PORT=8080',
  'MAX_RESPONSE_CHARS=12000',
  'LOG_LEVEL=info',
  'CACHE_TTL_MS=300000',
  'CACHE_MAX_SIZE=100',
  'NODE_ENV=production'
];

for (const setting of appSettings) {
  const [key, value] = setting.split('=');
  azCmd(`az webapp config appsettings set --name ${appName} --resource-group ${resourceGroup} --settings "${key}=${value}"`);
}
console.log(`✓ App settings configured`);

// Step 7: Enable stdout/stderr logging
console.log(`\n📝 Enabling logging...`);
azCmd(`az webapp log config --name ${appName} --resource-group ${resourceGroup} --web-server-logging filesystem`);
console.log(`✓ Logging enabled`);

// Step 8: Summary
console.log(`\n✅ Setup complete!\n`);
console.log(`📌 Next steps:`);
console.log(`\n1. Build and deploy:`);
console.log(`   node scripts/deploy-push.js ${appName}`);
console.log(`\n2. View live logs:`);
console.log(`   az webapp log tail --name ${appName} --resource-group ${resourceGroup}`);
console.log(`\n3. Open app in browser:`);
const defaultDomain = `https://${appName}.azurewebsites.net`;
console.log(`   ${defaultDomain}`);
console.log(`\n4. Call the health tool via MCP (if integrated with a client)`);
console.log(`\nℹ️  Free tier includes 60 min/day compute quota.`);
console.log(`   Enable Always-On for continuous uptime (small hourly cost).`);
console.log(`\n💾 Save these values for later:`);
console.log(`   App Name: ${appName}`);
console.log(`   Resource Group: ${resourceGroup}`);
console.log(`   Plan: ${planName}`);
