# Claude Desktop MCP Config

Add this to `~/Library/Application Support/Claude/claude_desktop_config.json` (adjust image/tag as needed):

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

If you want to load your own specs, mount them and override `SPEC_DIR`:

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
