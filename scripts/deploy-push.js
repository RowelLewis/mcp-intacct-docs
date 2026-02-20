#!/usr/bin/env node

/**
 * Azure App Service Deploy Script (cross-platform)
 *
 * Builds the app and deploys to Azure App Service:
 * 1. npm ci (clean install)
 * 2. npm run build (compile TypeScript)
 * 3. Create deployment ZIP
 * 4. Deploy ZIP to App Service
 *
 * Usage: node scripts/deploy-push.js <app-name> [resource-group]
 * Example: node scripts/deploy-push.js my-app my-app-rg
 *
 * Requires: Azure CLI installed and logged in
 */

import { execSync } from 'child_process';
import { createWriteStream, readdirSync, existsSync, statSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { createReadStream } from 'fs';
import archiver from 'archiver';

const args = process.argv.slice(2);
const appName = args[0] || 'mcp-intacct-doc-server';
const resourceGroup = args[1] || `${appName}-rg`;

// Directories
const projectRoot = resolve(new URL(import.meta.url).pathname, '..', '..');
const buildDir = join(projectRoot, 'build');
const dataDir = join(projectRoot, 'data');
const deployZip = join(projectRoot, '.deploy-package.zip');

function exec(cmd, description) {
  console.log(`\n⏳ ${description}...`);
  try {
    execSync(cmd, {
      cwd: projectRoot,
      stdio: 'inherit'
    });
    console.log(`✓ ${description}`);
  } catch (err) {
    console.error(`❌ ${description} failed`);
    process.exit(1);
  }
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

console.log(`\n🚀 Deploying to Azure App Service\n`);
console.log(`App Name: ${appName}`);
console.log(`Resource Group: ${resourceGroup}`);

// Step 1: Build
exec('npm ci', 'Installing dependencies');
exec('npm run build', 'Compiling TypeScript');

// Step 2: Verify build artifacts
console.log(`\n🔍 Verifying build artifacts...`);
if (!existsSync(buildDir)) {
  console.error(`❌ Build directory not found: ${buildDir}`);
  process.exit(1);
}
console.log(`✓ Build directory exists`);

// Step 3: Create ZIP archive
console.log(`\n📦 Creating deployment package...`);
(async () => {
return await new Promise((resolve, reject) => {
  const output = createWriteStream(deployZip);
  const archive = archiver('zip', { zlib: { level: 6 } });

  output.on('close', async () => {
    const sizeKb = Math.round((statSync(deployZip).size) / 1024);
    console.log(`✓ Created deployment ZIP (${sizeKb} KB)`);

    // Step 4: Deploy
    console.log(`\n🚀 Uploading to Azure App Service...`);
    try {
      azCmd(`az webapp deployment source config-zip --name ${appName} --resource-group ${resourceGroup} --src ${deployZip}`);
      console.log(`✓ Deployment uploaded`);

      // Cleanup
      console.log(`\n🧹 Cleaning up temporary files...`);
      execSync(`rm ${deployZip}`, { stdio: 'pipe' });
      console.log(`✓ Cleaned up`);

      // Summary
      console.log(`\n✅ Deployment complete!\n`);
      console.log(`📌 Next steps:`);
      console.log(`\n1. Wait 1-2 minutes for App Service to restart`);
      console.log(`\n2. Check deployment status:`);
      console.log(`   az webapp deployment list --name ${appName} --resource-group ${resourceGroup}`);
      console.log(`\n3. View live logs:`);
      console.log(`   az webapp log tail --name ${appName} --resource-group ${resourceGroup}`);
      console.log(`\n4. Call the health tool:`);
      console.log(`   curl https://${appName}.azurewebsites.net/tools`);
      console.log(`\n5. Make requests (via MCP client or HTTP):`);
      console.log(`   POST https://${appName}.azurewebsites.net/call`);
      console.log(`   { "name": "search-endpoints", "arguments": { "query": "account" } }`);

      resolve();
    } catch (err) {
      console.error('❌ Deployment failed');
      process.exit(1);
    }
  });

  archive.on('error', (err) => {
    console.error('❌ ZIP creation failed:', err.message);
    reject(err);
  });

  output.on('error', (err) => {
    console.error('❌ File write failed:', err.message);
    reject(err);
  });

  archive.pipe(output);

  // Add build directory (compiled TypeScript)
  console.log(`  Adding compiled code...`);
  archive.directory(buildDir, 'build');

  // Add node_modules (production only)
  const nodeModulesDir = join(projectRoot, 'node_modules');
  if (existsSync(nodeModulesDir)) {
    console.log(`  Adding node_modules...`);
    archive.directory(nodeModulesDir, 'node_modules');
  }

  // Add package.json files
  console.log(`  Adding package files...`);
  archive.file(join(projectRoot, 'package.json'), { name: 'package.json' });
  if (existsSync(join(projectRoot, 'package-lock.json'))) {
    archive.file(join(projectRoot, 'package-lock.json'), { name: 'package-lock.json' });
  }

  // Add data directory (spec files)
  if (existsSync(dataDir)) {
    console.log(`  Adding spec data...`);
    archive.directory(dataDir, 'data');
  }

  // Create .gitignore for the root (to signal Git to ignore this)
  archive.append('', { name: '.gitignore' });

  archive.finalize();
});
}).catch(err => {
  console.error('❌ Fatal error:', err.message);
  process.exit(1);
})();
