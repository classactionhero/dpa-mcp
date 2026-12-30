# Down Payment Assistance Matching MCP Server

Matches buyers to published down payment assistance programs by state. Data only, no lending advice.

Live at **https://dpa-mcp.jzeichner.workers.dev/mcp** (MCP Streamable HTTP). Free read-only tools; a free API key raises limits. Privacy: https://classactionhero.app/privacy/ Support: press@classactionhero.app

Tools: dpa_stats, match_dpa, program_detail, search_programs, stacking_check

```json
{
  "mcpServers": {
    "dpa": {
      "url": "https://dpa-mcp.jzeichner.workers.dev/mcp",
      "type": "streamable-http"
    }
  }
}
```

Registry: `app.classactionhero/dpa-match` v1.0.0, Official MCP Registry status active, read back 2026-12-28 (registry-readback.json in the payer-first program folder).
