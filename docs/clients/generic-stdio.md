# Generic MCP (stdio) Connection

Use this pattern to connect any MCP-capable client over stdio via Docker:

```json
{
  "mcpServers": {
    "intacct-docs": {
      "command": "docker",
      "args": ["run", "-i", "ghcr.io/your-org/mcp-intacct-doc-server:latest"]
    }
  }
}
```

With custom specs mounted:

```json
{
  "mcpServers": {
    "intacct-docs": {
      "command": "docker",
      "args": [
        "run", "-i",
        "-v", "/absolute/path/to/specs:/specs",
        "-e", "SPEC_DIR=/specs",
        "ghcr.io/your-org/mcp-intacct-doc-server:latest"
      ]
    }
  }
}
```

If your client supports `url`-based MCP (http), front this server with an MCP-to-HTTP shim (not included) and point `url` to that adapter.
