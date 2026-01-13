# Ops Runbook: MCP Intacct Doc Server

## Overview
MCP server that serves Sage Intacct OpenAPI docs via MCP tools. Single-process, in-memory indexes. Startup loads specs, then serves MCP over stdio.

## Build & Deploy (summary)
- Build: `npm ci && npm run build`
- Image: `docker build -t mcp-intacct-doc-server .`
- Azure manual deploy: see `docs/azure-manual-deploy.md`

## Configuration
- `MAX_RESPONSE_CHARS` (default 12000): caps response size; excess is truncated with a notice.
- `LOG_LEVEL` (default `info`): one of `error|warn|info|debug`.
- `SPEC_DIR` (default `/app/data/sage-intacct-rest-api` in Docker): directory scanned for all `*.openapi.yaml` specs to load at startup.

## Start
```bash
npm run build
node build/index.js
```
Or run the Docker image:
```bash
docker run --rm -e MAX_RESPONSE_CHARS=12000 mcp-intacct-doc-server
```

## Health
- Tool: `health` (MCP) returns readiness plus counts (endpoints, schemas, tags) and metrics (totalRequests, totalErrors, toolCalls, startupMs).
- Readiness gate: all tools except `health` are rejected until specs finish loading.

## Logs
- Structured JSON to stdout/stderr with fields: `timestamp`, `level`, `message`, plus metadata.
- Adjust verbosity with `LOG_LEVEL`.

## Metrics (in-process)
- Counts: totalRequests, totalErrors, per-tool call counts, startupMs.
- Exposed via `health` tool; not exported externally. For production telemetry, scrape/forward via sidecar if needed.

## Common Operations
- Restart: stop and start the process/container. Startup is quick (parse + index specs).
- Scaling: single-process design; run multiple replicas if needed. Specs load at startup; memory footprint increases with replicas.
- Config change: restart with new env vars.

## Troubleshooting
- Startup failure: check logs for spec load errors; ensure `data/sage-intacct-rest-api/*` files exist.
- Missing endpoints/schemas: use `search-endpoints` or `list-tags` to discover; paths and schema names are case-sensitive.
- Large responses: lower `MAX_RESPONSE_CHARS` to reduce payload size.

## Maintenance
- Dependencies: run `npm audit --production` periodically; keep `@modelcontextprotocol/sdk` current.
- Secrets: none required today; run secret scans before release.
- Versioning: tag releases and publish changelog (to be defined).

## DR / Recovery
- Stateless service; redeploy container/image. Ensure specs are packaged with the image (Dockerfile copies `data/`).

## Pending Improvements
- External metrics/exporter (Prometheus/OTel) and correlation IDs.
- Rate limits / timeouts for expensive responses.
- Pagination/streaming for very large outputs.