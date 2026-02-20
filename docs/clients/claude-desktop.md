# Claude Desktop MCP Config

Add this to `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "intacct-docs": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-intacct-doc-server-2/build/index.js"],
      "env": {
        "SPEC_DIR": "/absolute/path/to/mcp-intacct-doc-server-2/data/sage-intacct-rest-api"
      }
    }
  }
}
```

Build the server first:
```bash
npm ci && npm run build
```

If you want to load specs from a custom directory, update `SPEC_DIR` to point to a folder containing `*.openapi.yaml` files.

## HTTP (Azure App Service)

If the server is deployed to Azure App Service with `TRANSPORT=http`, you can connect via HTTP instead:

```json
{
  "mcpServers": {
    "intacct-docs": {
      "url": "https://<app-name>.azurewebsites.net"
    }
  }
}
```
