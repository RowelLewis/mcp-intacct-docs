# Azure App Service Free Tier Migration — Complete Summary

## Overview
Migrated from **Azure Container Apps** (Docker-based, expensive) to **Azure App Service Free Tier** with **local deployment scripts** (no CI/CD automation).

**Cost reduction:** ~$30/mo → $0/mo (free tier) or ~$9.50/mo (always-on)

---

## Changes Made

### Removed Files
- ❌ `Dockerfile` — no longer needed (direct Node.js deployment)
- ❌ `docker-compose.yml` — Docker Compose not used
- ❌ `.dockerignore` — Docker exclusions not needed
- ❌ `docs/azure-manual-deploy.md` — replaced with new guide

### New Files
- ✅ `scripts/deploy-setup.js` — create Azure resources (RG, plan, web app)
- ✅ `scripts/deploy-push.js` — build, ZIP, and deploy to App Service
- ✅ `scripts/deploy-logs.js` — stream live logs from App Service
- ✅ `scripts/deploy-clean.js` — destroy all Azure resources
- ✅ `docs/azure-app-service-deploy.md` — comprehensive deployment guide
- ✅ `docs/DEPLOYMENT_QUICK_START.md` — quick reference
- ✅ `.deployignore` — exclude files from deployment ZIP
- ✅ `.env.example` — updated with HTTP transport settings

### Modified Files
- ✏️ `package.json`
  - Added `archiver` dependency (for ZIP creation)
  - Added npm scripts: `deploy:setup`, `deploy:push`, `deploy:logs`, `deploy:clean`
- ✏️ `.github/workflows/ci.yml`
  - Removed Docker build steps
  - Added summary message about local deployment

---

## Deployment Workflow

### Setup (One-time)
```bash
npm run deploy:setup my-app eastus
```

Creates:
- Resource group
- App Service Plan (Free)
- Web App (Node.js 20)
- Environment variables
- Logging

### Deploy (After code changes)
```bash
npm run deploy:push my-app
```

Steps:
1. `npm ci` (clean install)
2. `npm run build` (compile TypeScript)
3. Create deployment ZIP
4. Deploy to App Service
5. App Service restarts with new code

### Monitor
```bash
npm run deploy:logs my-app
```

Streams live logs in real-time.

### Cleanup
```bash
npm run deploy:clean my-app-rg
```

⚠️ Deletes all resources (requires confirmation).

---

## Script Architecture

All scripts are **cross-platform Node.js** (Linux, Windows, macOS):

- **No shell scripts** (bash/batch compatibility issues)
- **No external dependencies** beyond `archiver` (for ZIP)
- **Calls Azure CLI underneath** (users run `az` commands indirectly)
- **Clear error messages** with helpful suggestions

### Script Locations
```
scripts/
├── deploy-setup.js    # Create Azure resources
├── deploy-push.js     # Build & deploy
├── deploy-logs.js     # Stream logs
└── deploy-clean.js    # Destroy resources
```

---

## Environment Configuration

App Service sets these automatically during `deploy:setup`:

| Variable | Value | Purpose |
|----------|-------|---------|
| `SPEC_DIR` | `/app/data/sage-intacct-rest-api` | OpenAPI specs location |
| `TRANSPORT` | `http` | HTTP transport (vs. stdio MCP) |
| `HTTP_PORT` | `8080` | Port (mapped to 80/443 by App Service) |
| `MAX_RESPONSE_CHARS` | `12000` | Response size cap |
| `LOG_LEVEL` | `info` | Log verbosity |
| `CACHE_TTL_MS` | `300000` | Cache duration (5 min) |
| `CACHE_MAX_SIZE` | `100` | Max cached responses |
| `NODE_ENV` | `production` | Environment |

To update after deployment:
```bash
az webapp config appsettings set \
  --name my-app \
  --resource-group my-app-rg \
  --settings "MAX_RESPONSE_CHARS=8000"
```

---

## Architecture Changes

### Before (Docker → Container Apps)
```
Code → npm build → Dockerfile → Docker image → ACR registry → Container Apps → HTTP
                                    ↓
                             Multi-stage build
                             Alpine Linux
                             Manual deployment commands
```

### After (Direct → App Service)
```
Code → npm build → ZIP archive → HTTP → App Service (Node.js runtime)
                                            ↓
                                     Automatic restart
                                     Built-in HTTP
                                     Managed logging
```

**Benefits:**
- ✅ Simpler (no Docker layer)
- ✅ Cheaper (free tier)
- ✅ Local control (run scripts from your machine)
- ✅ Faster deploys (ZIP is smaller than container images)
- ✅ Native HTTP (no proxy needed)

---

## Cost Comparison

| Setup | Cost/month | Compute | Uptime |
|-------|-----------|---------|--------|
| **Old (Container Apps)** | ~$30 | 0.5 CPU, 1 GB | 24/7 |
| **New (Free tier)** | $0 | Shared | 60 min/day |
| **New (Always-on, B1)** | ~$9.50 | 1 CPU, 1 GB | 24/7 |
| **New (Standard, S1)** | ~$45 | Auto-scale | 24/7 + scale |

---

## Limitations & Tradeoffs

### Free Tier
- ⚠️ **60-minute compute quota** — app suspends after 60 min
- ⚠️ **Shared CPU** — may throttle under load
- ⚠️ **Single instance** — no redundancy
- ✅ **$0/month cost**

### Solution
Enable "Always On" (automatically upgrades to B1, ~$9.50/month) for continuous uptime.

---

## Testing

### Build Verification
```bash
npm run build
npm test
```

All tests pass ✓

### Script Syntax Validation
All Node.js scripts validated for correct syntax ✓

### Deployment Ready
- ✅ `archiver` dependency added to `package.json`
- ✅ All npm scripts configured
- ✅ CI/CD updated (build + test only, no deployment)
- ✅ Documentation complete
- ✅ Quick start guide included

---

## Next Steps for User

1. **Install Azure CLI:**
   ```bash
   az login
   ```

2. **Deploy:**
   ```bash
   npm run deploy:setup my-app eastus
   npm run deploy:push my-app
   ```

3. **Test:**
   ```bash
   npm run deploy:logs my-app
   curl https://my-app.azurewebsites.net/tools
   ```

4. **Monitor & Update:**
   - Logs: `npm run deploy:logs my-app`
   - Deploy updates: `npm run deploy:push my-app`

5. **Cleanup (when done):**
   ```bash
   npm run deploy:clean my-app-rg
   ```

---

## Documentation

- **Full reference:** [`docs/azure-app-service-deploy.md`](docs/azure-app-service-deploy.md)
  - Complete commands, configuration, troubleshooting, scaling, monitoring

- **Quick start:** [`docs/DEPLOYMENT_QUICK_START.md`](docs/DEPLOYMENT_QUICK_START.md)
  - 3 commands to deploy

- **Operations:** [`docs/ops-runbook.md`](docs/ops-runbook.md)
  - How to run the server, health checks, logs

---

## Summary

✅ **Removed:** Docker (Dockerfile, docker-compose.yml, ACR deployment)
✅ **Added:** Local deployment scripts (cross-platform Node.js)
✅ **Result:** 60–100% cost reduction, simpler deployment, local control
✅ **Cost:** Free tier ($0/mo) or Always-on B1 (~$9.50/mo)
✅ **Time to deploy:** 3 commands, ~2 minutes
