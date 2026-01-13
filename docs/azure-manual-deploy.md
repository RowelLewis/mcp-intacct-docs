# Manual Deployment to Azure (Container-based)

This guide shows a simple, manual flow to deploy the MCP Intacct Doc Server as a container on Azure. It uses Azure Container Registry (ACR) to store the image and Azure Container Apps (or Azure Container Instances) to run it. Adjust names/regions to your environment.

## Prerequisites
- Node.js 18+ and npm (for building) — already enforced via `engines`
- Docker CLI
- Azure CLI (`az`) logged in: `az login`
- An Azure subscription with permission to create ACR and Container Apps (or Container Instances)

## Configuration
- Environment variables:
  - `MAX_RESPONSE_CHARS` (optional, default 12000)
  - `SPEC_DIR` (optional, default `/app/data/sage-intacct-rest-api`): directory containing `*.openapi.yaml` files to load
- Ports: container listens on **stdio** for MCP; if exposing over HTTP, wrap in a proxy (not provided). For container health, we expose the MCP process only; Container Apps/ACI can use a command override for a dummy TCP port if needed.

## Build the image
```bash
npm ci
npm run build
docker build -t mcp-intacct-doc-server:latest .
```

## Create ACR (once)
```bash
ACR_NAME=<your-acr-name>
ACR_RG=<resource-group>
az group create --name $ACR_RG --location eastus
az acr create --name $ACR_NAME --resource-group $ACR_RG --sku Basic
az acr login --name $ACR_NAME
```

## Tag and push
```bash
ACR_LOGIN=$(az acr show -n $ACR_NAME --query loginServer -o tsv)
docker tag mcp-intacct-doc-server:latest $ACR_LOGIN/mcp-intacct-doc-server:latest
docker push $ACR_LOGIN/mcp-intacct-doc-server:latest
```

## Deploy to Azure Container Apps (recommended)
```bash
APP_RG=<app-resource-group>
ENV_NAME=<containerapps-env>
az group create --name $APP_RG --location eastus
az containerapp env create --name $ENV_NAME --resource-group $APP_RG --location eastus

az containerapp create \
  --name mcp-intacct-doc-server \
  --resource-group $APP_RG \
  --environment $ENV_NAME \
  --image $ACR_LOGIN/mcp-intacct-doc-server:latest \
  --registry-server $ACR_LOGIN \
  --ingress external \
  --target-port 8080 \
  --env-vars MAX_RESPONSE_CHARS=12000 SPEC_DIR=/app/data/sage-intacct-rest-api \
  --cpu 0.5 --memory 1Gi
```

> Note: The server uses stdio for MCP; if you need HTTP ingress, front it with a lightweight proxy that speaks MCP over HTTP or add an HTTP adapter. The `target-port 8080` placeholder satisfies Container Apps’ requirement; consider adding a health sidecar or simple TCP listener if needed.

## Alternative: Azure Container Instances (simpler, fewer knobs)
```bash
ACI_RG=<aci-resource-group>
az group create --name $ACI_RG --location eastus
az container create \
  --name mcp-intacct-doc-server \
  --resource-group $ACI_RG \
  --image $ACR_LOGIN/mcp-intacct-doc-server:latest \
  --registry-login-server $ACR_LOGIN \
  --ports 8080 \
  --cpu 1 --memory 1.5 \
  --environment-variables MAX_RESPONSE_CHARS=12000
```

## Health and readiness
- The `health` tool returns readiness plus index counts. During startup, requests are rejected until specs are loaded.
- For platform health probes, you can add a tiny TCP listener (sidecar) or HTTP shim if required by your runtime.

## Operations checklist
- Keep `data/` OpenAPI files bundled in the image (already copied by Dockerfile).
- Monitor logs from the container platform (stdout/stderr). Consider structured logging in future.
- Set `MAX_RESPONSE_CHARS` lower if responses are too large for your client.
- Use the GitHub Actions workflow as a reference for build/test before pushing images.

## Cleanup
```bash
az group delete --name $APP_RG --yes --no-wait
az group delete --name $ACR_RG --yes --no-wait
```