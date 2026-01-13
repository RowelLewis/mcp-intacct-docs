# Cursor / Continue MCP Config

Example MCP block (adapt paths/command as needed):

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
