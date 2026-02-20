# Ops Runbook: MCP Intacct Doc Server

## Overview
MCP server that serves Sage Intacct OpenAPI docs via MCP tools. Single-process, in-memory indexes. Startup loads specs, then serves MCP over stdio or HTTP.

## Build & Deploy (summary)
- Build: `npm ci && npm run build`
- Local run: `node build/index.js`
- Azure deploy: `npm run deploy:push <app-name>` (see `docs/azure-app-service-deploy.md`)

## Configuration
- `MAX_RESPONSE_CHARS` (default 12000): caps response size; excess is truncated with a notice.
- `LOG_LEVEL` (default `info`): one of `error|warn|info|debug`.
- `SPEC_DIR` (default `../data/sage-intacct-rest-api`): directory scanned for all `*.openapi.yaml` specs to load at startup.
- `TRANSPORT` (default `stdio`): `stdio` for MCP clients, `http` for web/HTTP clients.
- `HTTP_PORT` (default `3000`): port used when `TRANSPORT=http`.
- `MAX_BODY_BYTES` (default `1048576`): max HTTP request body size in bytes.
- `RATE_LIMIT_RPM` (default `60`): max requests per minute per IP.

## Start

### Local (stdio MCP)
```bash
npm run build
node build/index.js
```

### Local (HTTP)
```bash
TRANSPORT=http HTTP_PORT=3000 node build/index.js
```

### Azure App Service
```bash
# First-time setup
npm run deploy:setup <app-name> <region>

# Deploy (after code changes)
npm run deploy:push <app-name>
```

See `docs/azure-app-service-deploy.md` for full Azure deployment reference.

## Health
- Tool: `health` (MCP) returns readiness plus counts (endpoints, schemas, tags) and metrics (totalRequests, totalErrors, toolCalls, startupMs).
- HTTP: `GET /health` when running with `TRANSPORT=http`.
- Readiness gate: all tools except `health` are rejected until specs finish loading.

## Logs
- Structured JSON to stdout/stderr with fields: `timestamp`, `level`, `message`, plus metadata.
- Adjust verbosity with `LOG_LEVEL`.
- Azure App Service logs: `npm run deploy:logs <app-name>`

## Metrics (in-process)
- Counts: totalRequests, totalErrors, per-tool call counts, startupMs.
- Exposed via `health` tool; not exported externally. For production telemetry, scrape/forward via sidecar if needed.

## Common Operations
- Restart: stop and start the process. Startup is quick (parse + index specs).
- Config change: restart with new env vars. On App Service, update settings via Azure CLI then restart.
- Scaling: single-process design; run multiple replicas if needed. Specs load at startup; memory footprint increases with replicas.

```bash
# Update a setting on App Service
az webapp config appsettings set \
  --name <app-name> \
  --resource-group <app-name>-rg \
  --settings "MAX_RESPONSE_CHARS=8000"
```

## Troubleshooting
- Startup failure: check logs for spec load errors; ensure `data/sage-intacct-rest-api/*` files exist.
- Missing endpoints/schemas: use `search-endpoints` or `list-tags` to discover; paths and schema names are case-sensitive.
- Large responses: lower `MAX_RESPONSE_CHARS` to reduce payload size.
- App Service cold start: free tier suspends after 60 min of inactivity; upgrade to B1 with "Always On" for continuous uptime.

## Maintenance
- Dependencies: run `npm audit --production` periodically; keep `@modelcontextprotocol/sdk` current.
- Secrets: none required today; run secret scans before release.
- Versioning: tag releases and publish changelog (to be defined).

## DR / Recovery
- Stateless service; redeploy from source. Specs are bundled in the deployment ZIP.
- Full redeploy: `npm run deploy:push <app-name>`
- Full teardown and rebuild: `npm run deploy:clean <app-name>-rg` then `npm run deploy:setup <app-name> <region>`

## Pending Improvements
- External metrics/exporter (Prometheus/OTel) and correlation IDs.
- Rate limits / timeouts for expensive responses.
- Pagination/streaming for very large outputs.
