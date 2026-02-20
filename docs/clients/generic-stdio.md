# Generic MCP (stdio) Connection

Use this pattern to connect any MCP-capable client over stdio:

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

With specs from a custom directory, set `SPEC_DIR` to any folder containing `*.openapi.yaml` files.

## HTTP

If the server is running with `TRANSPORT=http` (locally or via Azure App Service), clients that support URL-based MCP can connect directly:

```json
{
  "mcpServers": {
    "intacct-docs": {
      "url": "https://<app-name>.azurewebsites.net"
    }
  }
}
```

For local HTTP, use `http://localhost:3000` (or whichever port `HTTP_PORT` is set to).
