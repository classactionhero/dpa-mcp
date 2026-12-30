# Privacy — Down Payment Assistance Matching MCP

Last updated December 28, 2026.

Operated by Class Action Hero. Contact: classactionherohq@proton.me
MCP endpoint: https://dpa-mcp.jzeichner.workers.dev/mcp
Registry name: app.classactionhero/dpa-match

## Cookies

**This server sets no cookies.** Cloudflare, which hosts the
server, may set cookies under its own policy.

## What the server receives when you call it

- **Tool-call arguments**: the matching inputs you supply to
  match_dpa (state, household income, home price, first-time-buyer
  status, property type, loan type) and program filters or ids for
  the other tools. These inputs are used only to run the match in
  that request. This server has no accounts and does not store a
  profile of your finances.
- **Tool-call metadata**: per-tool and per-day call counts in
  aggregate (fleet ToolStats store, operator-only).
- **API key identifier, if you use a key.** Anonymous callers are
  limited to 25 tool calls per day per IP address. A free fleet API
  key raises the limit to 1,000 per day; keyed callers are counted
  by a SHA-256 hash prefix of the key. The raw key is never stored
  or logged by this server. Keys are issued at
  https://classactionhero.app/api/ .

## What the server does not do

No sale of data. No advertising or third-party trackers. No lender
steering and no referrals to specific lenders: the server returns
program facts and rule-based matches only. Every payload carries
the notice: "Program information only, not lending or financial
advice. Verify current terms with the program administrator."

## Retention

Aggregate per-tool, per-day counts, and per-key-hash daily limit
counters. Matching inputs are processed in the request.
Deletion or correction requests: classactionherohq@proton.me.

## What this server's tools access

match_dpa, search_programs, program_detail, stacking_check, and
dpa_stats, all over a dataset of 84 published down payment
assistance programs baked into the server. Fields a program does
not publish are returned as null, never estimated.

## Data sources

Published program pages from the program administrators (state
housing finance agencies and local program administrators), listed
on the administrators' published program pages; 84 programs covering all 50
states plus DC, plus one nationwide program (Chenoa Fund), each
record carrying its source URL and last verified date
(2026-12-28).
