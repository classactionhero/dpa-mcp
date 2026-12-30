# STATUS: Down Payment Assistance Matching MCP

Updated: 2026-12-28

## Live

- URL: https://dpa-mcp.jzeichner.workers.dev/
- MCP endpoint: https://dpa-mcp.jzeichner.workers.dev/mcp
- Health: {"ok": true, "server": "dpa-mcp", "version": "1.0.0"}

## Dataset

- Programs: 84 (82 offered, 2 closed or paused and excluded from
  matching: CalHFA Dream For All closed for 2026, WHEDA Capital Access
  paused)
- Coverage: all 50 states plus DC, plus 1 nationwide program
- Refresh: refresh.py run once on 2026-12-28, 9 of 9 unique source
  URLs returned HTTP 200, 0 failed (freshness.json, refresh.log)

## Golden and verify

- GOLDEN.md: 9 cases computed from the dataset before deploy (CA, TX,
  honest empty KS result, FL price limit exclusion, stacking CONFLICT,
  UNKNOWN and COMPATIBLE, NY search, Chenoa detail, stats)
- Chassis verify against the live server with calls.json:
  RESULT: ALL PASS (verify-result.txt)

## Registry

- Published: app.classactionhero/dpa-match version 1.0.0 to the MCP
  Registry on 2026-12-28 (mcp-publisher, DNS login for
  classactionhero.app; the publisher needed the hex key in key.hex,
  not key.pem, and server.json description had to be shortened to the
  registry 100 character limit)
- Read back: registry search for "dpa" returns
  app.classactionhero/dpa-match (registry-readback.json)

## Monetization

- monetization/PRICING.md: per seat for lenders and realtors, $499/mo
  B2B license for lender platforms and CRMs
- monetization/MARKETPLACES.md: API.market and MCPize copy, staged only
- monetization/LICENSE-OFFER.md: $499/mo draft offer, staged only,
  no sends made

## Kill criterion and deadline

- Pause if fewer than 40 verified programs at day 30 (current: 84
  verified, so this is not close), or zero license interest by
  2027-02-28
- First dollar deadline: 2027-02-28

## Blockers

- None open. Note for the next run: on 2026-12-28 the Cloudflare API
  and workers.dev reads from this VM dropped connections intermittently
  (RemoteDisconnected and IncompleteRead from Python urllib, while
  curl succeeded). Deploy and verify both completed after retries once
  traffic settled. If it recurs, retry in a loop and expect several
  attempts per step.

Chassis: 1.1.1 (fleet single-source, adopted 2026-12-28, missing-items WS2; pointers + key rollup + skills serving + /privacy live, golden verify ALL PASS post-deploy).
