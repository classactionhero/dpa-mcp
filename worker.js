// dpa-match — Down Payment Assistance Matching MCP server (fleet chassis v1.1.1).
//
// Model Context Protocol server over Streamable HTTP (JSON-RPC 2.0),
// implemented with no dependencies so it runs as a plain Cloudflare
// Worker module. Chassis forked from granary-mcp / cah-mcp (the proven
// fleet pattern), with the milk-program Lane 2 key funnel built in.
//
// Routes:
//   POST / or /mcp                  MCP JSON-RPC endpoint
//   GET  / or /mcp                  JSON index (with live data block)
//   GET  /health                    liveness
//   GET  /llms.txt                  plain-text server summary for agents
//   GET  /server-card, /mcp/server-card
//                                   SEP-2127 MCP Server Card
//   GET  /.well-known/ai-catalog.json
//                                   AI Catalog entry pointing at the card
//   GET  /.well-known/glama.json   Glama ownership file
//   GET  /.well-known/skills/index.json,
//        /.well-known/agent-skills/index.json
//                                   Agent Skills discovery index (v0.2.0)
//   GET  /.well-known/skills/<name>/SKILL.md (and agent-skills twin)
//                                   skill payload the index points at
//   GET  /admin/tool-stats         ToolStats DO read (X-Admin-Secret)
//   GET  /trust                     trust page (live data + golden sample)
//   GET  /robots.txt, /sitemap.xml  crawler directives + public-page map
//   GET  /.well-known/mcp/server-card.json
//                                   well-known server card (static
//                                   Smithery-format card when the
//                                   server's config stamps one, else
//                                   the live SEP-2127 card)
//   GET  /receipts/{id}             receipt lookup (requester key or admin)
//   POST /receipts/verify           verify a held receipt (unauthenticated)
//   GET  /.well-known/receipt-keys.json
//                                   receipt signing keys (receipts servers)
//
// KEY FUNNEL (fleet-shared): every tools/call resolves an optional
// Bearer key against the shared fleet key store (the cah-api-tiers
// worker's GET /v1/usage on its workers.dev host; a Worker fetching
// another Worker's custom domain on the same zone does not reliably
// reach it, verified 2026-12-12). Any verified tier, free included,
// makes the caller keyed. Invalid or unreachable store = anonymous,
// fail soft, never an outage. Daily caps on tools/call ONLY:
// anonymous 25 per IP per PT day, keyed 1,000 per key-hash per PT day
// (SHA-256 prefix; the raw key is never stored or logged). Buckets are
// per-isolate in-memory: a funnel nudge, not a hard billing gate.
// initialize / tools/list / ping are never capped.
//
// Every data result carries the source line as a second text block.
// Error results carry NO structuredContent (an error payload cannot
// satisfy a tool's outputSchema; strict validators would reject the
// error itself). No em dashes in any user-facing string.

// Fleet chassis version. Reported on /health, the GET index,
// /admin/tool-stats and llms.txt, so "which chassis is live where" is
// a fact read from the server, never a guess from a ledger.
// v1.1.0 (2026-12-28, synergy audit BUILD-NOW #1): cross-server
// pointer engine (one pointer max, adjacency or cap-hit only, never
// on paid-tier results, no extra upstream call to decide it) +
// pointer_fired counters + per-key-hash usage counting in ToolStats
// for the cross-server key rollup. See
// mcp-fleet/synergies-2026-12-28/specs/cross-pointer-and-fleet-key.md
// v1.2.2 (2026-12-29): MCP-advertised surface reduced to tools only.
// initialize no longer advertises the resources capability or the
// SEP-2640 skills extension, and resources/*, prompts/* and skills/*
// over MCP return method-not-found, matching the shape Anthropic's
// Connectors Directory reader approved on the non-chassis servers
// (CAH, UK Companies). The directory reader failed all 10 chassis
// servers with "couldn't read everything that your server lists"
// while the tools themselves measured clean; see
// mcp-fleet/claude-submissions-2026-12-29/NEEDS-CHANGES-DIAGNOSIS.md.
// Skills are still published over HTTP at /.well-known/skills/
// (the skills.sh surface, unchanged). If the skills extension is
// ever re-advertised over MCP, first make skills/list return the
// sha256:-prefixed digest format the well-known index uses and
// implement resources/templates/list (empty list) under any
// declared resources capability.
// v1.2.3 (2026-12-30, CTR program W1): agent measurement in the
// ToolStats DO. initialize events carry a privacy-preserving agent
// fingerprint (SHA-256 over clientInfo name+version +
// protocolVersion + key-id-or-IP-/24; no raw IPs stored, ever),
// tools/list and tools/call events join to sessions (Mcp-Session-Id
// when the client sends one, else a hash of IP /24 + presented-key
// hash + user-agent), and GET /admin/tool-stats gains an `agents`
// block: initialize events, unique fingerprints, tools/list events,
// first-call and repeat-call sessions, payoff sessions, keyed
// sessions, per-client-family counts. Known crawler/inspector
// clients (fleet-health, ctr-program-probe, glama, registry,
// validator patterns) are bucketed `crawler` and excluded from the
// agent metrics. Spec: mcp-fleet/agent-ctr-2026-12-30/MEASUREMENT.md.
// Tool behavior is unchanged: measurement is awaited but
// fail-silent, and no response byte depends on it.
// v1.2.4 (2026-12-30, SEO pass): head layer only. /trust gains a
// task-language title + meta description + canonical + JSON-LD from
// config seo_title/seo_description; new GET routes /robots.txt
// (content-signals preamble preserved + allow-all + sitemap),
// /sitemap.xml, and /.well-known/mcp/server-card.json (static
// Smithery-format card when config stamps one, else the live
// SEP-2127 card). No tool, price, cap or data behavior changed.
// v1.2.5 (2026-12-30, CTR program W4 funnel pilot, config-gated):
// funnel responses per mcp-fleet/agent-ctr-2026-12-30/FUNNEL.md,
// live first on Commerce Verify. When a server's config carries a
// "funnel" block: (1) an anonymous cap hit returns a normal
// (isError: false) structured envelope — status cap_reached, the
// limit, a bounded honest taste from the tools module's optional
// funnelTaste(data, tool) hook (counts / verdict class / standing
// summary only, never records, never fabricated; once per caller
// per day, later hits get the short form), a machine-readable
// next_step an agent can execute, and the paid_path from config —
// instead of the plain error text; the receipt still writes for
// the denied call and rides in _meta as usual. (2) A tool declaring
// keyRequired answers keyless callers with the same envelope
// family at status key_required (no Commerce Verify tool is keyed
// today; the branch is harness-verified). (3) A tool may declare
// routeError(args, message) returning {tool, why, with}; when it
// returns one, the error result gains that object as a second text
// block (the {error, try_instead} shape) and in _meta.try_instead
// (error results still carry NO structuredContent, per the header
// rule). (4) Successful results from config "hero_tools" gain the
// _meta.fleet state footer {keyed, calls_today_scope,
// sibling_hint?}. Servers without a funnel block keep the exact
// pre-v1.2.5 behavior in every path. No tier, cap, or price change.
// v1.2.6 (2026-12-30, surface-pruning pass, craft study L8): a
// client may connect with ?profile=lite (or the header
// X-MCP-Profile: lite) to receive only the server's lite tool set
// (config.json "lite_tools": hero/verdict tools plus discovery).
// No profile requested, or no lite set stamped, = the full surface,
// byte-identical to pre-v1.2.6 behavior in every path. tools/call
// for a tool outside the lite set answers -32602, the same shape
// as an unknown tool. No tier, cap, or price change.
const CHASSIS_VERSION = "1.2.6";

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0]; // latest supported

// === FLEET CHASSIS CONFIG (per-server, stamped by build.py) =========
// CONFIG-BEGIN
// slug, name, hostname, tools module placeholder, data config live in config.json
// CONFIG-END
const SERVER_INFO = {
  name: "dpa-mcp",
  version: "1.0.0",
  title: "Down Payment Assistance Matching",
  websiteUrl: "https://dpa-mcp.jzeichner.workers.dev/",
};
const REGISTRY_NAME = "app.classactionhero/dpa-match";
const SOURCE = "Published down payment assistance program rules from state housing finance agencies and program administrators, curated 2026-12-28";
const HUMAN_URL = "https://dpa-mcp.jzeichner.workers.dev/";
const MCP_ENDPOINT = "https://dpa-mcp.jzeichner.workers.dev/mcp";
const SOURCE_LINE = "Source: Published down payment assistance program rules from state housing finance agencies and program administrators, curated 2026-12-28. Program information only, not lending or financial advice. Verify current terms with the program administrator.";
const INSTRUCTIONS = "Use this server to match homebuyers to published down payment assistance programs by state and buyer facts, to search and inspect full program records, to check whether two programs can be combined using only their published stacking notes, and to read dataset statistics. This is a data product only: no lender steering, no referrals to specific lenders, and no lending or financial advice. Program information only, not lending or financial advice. Verify current terms with the program administrator.";
const CARD_DESCRIPTION = "Matches homebuyers to real published down payment assistance programs (grants, forgivable loans, deferred loans and second mortgages) by state, income, home price, first time buyer status, property type and loan type, and checks program stacking from published notes. Data product only: no lender steering, no lender referrals, no lending advice.";
// SEP-2127 conformance (2026-12-30): the server card's description
// is capped at 100 chars by the normative schema, so the card uses
// this short description (config.json "card_description" — the
// server's Official Registry description, verbatim) and falls back
// to CARD_DESCRIPTION when a server has not stamped one.
const CARD_SHORT_DESCRIPTION = "Matches buyers to published down payment assistance programs by state. Data only, no lending advice.";
// Search/answer-engine head layer (SEO pass 2026-12-30, chassis
// v1.2.4): per-server task-language title + meta description for the
// one HTML page this server serves (/trust), stamped by build.py
// from config.json "seo_title" / "seo_description" (empty = fall
// back to the server title / card description). WELLKNOWN_CARD is
// the static Smithery-format server card stamped from config
// "wellknown_card_file" (null = serve the live SEP-2127 card at the
// well-known path instead).
const SEO_TITLE = "Down payment assistance programs a buyer can actually get — DPA Match";
const SEO_DESCRIPTION = "What down payment assistance can this buyer actually get, and can programs be combined on one purchase? DPA Match checks assistance programs in all 50 states and DC against buyer facts and returns the programs that match.";
const WELLKNOWN_CARD = null;
// robots.txt: Cloudflare's content-signals reservation preamble
// (the text the platform served for /robots.txt before the worker
// owned the route; preserved verbatim) plus an explicit allow-all
// group and the sitemap pointer, appended in robotsTxt().
const ROBOTS_PREAMBLE = `# As a condition of accessing this website, you agree to abide by the following
# content signals:

# (a)  If a content-signal = yes, you may collect content for the corresponding
#      use.
# (b)  If a content-signal = no, you may not collect content for the
#      corresponding use.
# (c)  If the website operator does not include a content signal for a
#      corresponding use, the website operator neither grants nor restricts
#      permission via content signal with respect to the corresponding use.

# The content signals and their meanings are:

# search:   building a search index and providing search results (e.g., returning
#           hyperlinks and short excerpts from your website's contents). Search does not
#           include providing AI-generated search summaries.
# ai-input: inputting content into one or more AI models (e.g., retrieval
#           augmented generation, grounding, or other real-time taking of content for
#           generative AI search answers).
# ai-train: training or fine-tuning AI models.

# ANY RESTRICTIONS EXPRESSED VIA CONTENT SIGNALS ARE EXPRESS RESERVATIONS OF
# RIGHTS UNDER ARTICLE 4 OF THE EUROPEAN UNION DIRECTIVE 2019/790 ON COPYRIGHT
# AND RELATED RIGHTS IN THE DIGITAL SINGLE MARKET.`;
function robotsTxt() {
  return ROBOTS_PREAMBLE +
    "\n\nUser-agent: *\nAllow: /\n\nSitemap: https://dpa-mcp.jzeichner.workers.dev/sitemap.xml\n";
}
function sitemapXml() {
  const paths = ["/", "/trust", "/llms.txt", "/server-card"];
  if (PRIVACY) paths.push("/privacy");
  const rows = paths.map((p) =>
    `  <url><loc>https://dpa-mcp.jzeichner.workers.dev${p}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`;
}
function trustJsonLd() {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SERVER_INFO.title,
    description: SEO_DESCRIPTION || CARD_DESCRIPTION,
    url: "https://dpa-mcp.jzeichner.workers.dev/",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Any (MCP client)",
    publisher: {
      "@type": "Organization",
      name: "Class Action Hero",
      url: "https://classactionhero.app",
    },
  });
}
// Cross-server pointers for THIS server (stamped from config.json
// "pointers" by build.py; empty array = no pointers, the default).
// Entry: {sibling_slug, sibling_name, sibling_host, trigger_tools[],
// triggers: ["adjacency"|"cap"], condition: {field, op, value},
// line_template}. line_template may use {field} placeholders read
// from the result payload and {sibling} for the sibling slug.
const POINTERS = [{"sibling_slug": "metro-data", "trigger_tools": ["match_programs"], "triggers": ["adjacency", "cap"], "condition": {"field": "matches.0.metro", "op": "exists"}, "line_template": "metro-data has the permit and property pack for this metro. Source: Fleet directory https://classactionhero.app/api/", "cap_line": "dpa-match matches buyers to down-payment assistance programs. Source: Fleet directory https://classactionhero.app/api/"}];
// Funnel responses (chassis v1.2.5, CTR program W4; stamped by
// build.py from config.json "funnel": {taste_mode, hero_tools: [],
// paid_path: {summary, url} | null}; null = funnel off, the
// default for every server that does not opt in).
const FUNNEL = null;
// Lite tool set for the ?profile=lite surface (chassis v1.2.6;
// stamped by build.py from config.json "lite_tools": an array of
// tool names, or null = no lite profile on this server).
const LITE_TOOLS = ["match_dpa", "search_programs", "program_detail", "stacking_check"];
// Agent Skills served by this server (SEP-2640, stamped by build.py
// from config.json "skills": [{name, description, content}]).
const SKILLS = [{"name": "dpa-match-a-buyer", "description": "Use when a lender, realtor, or buyer asks what down-payment assistance a buyer may qualify for. Teaches the canonical flow: buyer facts in, matched programs out with amounts, conditions, and verification dates, priced per seat (no per-call; the money is per closed loan). Magnet pattern: free match on one stuck deal.", "content": "---\nname: dpa-match-a-buyer\ndescription: Use when a lender, realtor, or buyer asks what down-payment assistance a buyer may qualify for. Teaches the canonical flow: buyer facts in, matched programs out with amounts, conditions, and verification dates, priced per seat (no per-call; the money is per closed loan). Magnet pattern: free match on one stuck deal.\n---\n\n## What the skill teaches\n\nWhen a real buyer profile exists to match; that program rules churn and every match carries the program's last-verified date; matches are leads for a lender's own underwriting, not approvals.\n\n## Canonical call sequence\n\n1) Collect buyer facts (location, income band, first-time status, price). 2) Match call. 3) Present programs ranked by fit with conditions attached.\n\n## Presentation rules (skill body)\n\nMatch list first with amounts and the condition that decides each; verification date per program. Never present a match as an approval or a guarantee of funds.\n\n## Serving notes (SEP-2640)\n\n- At publish, this spec becomes a single-file `SKILL.md` (frontmatter `name` = `dpa-match-a-buyer`, description above, body = teaches + sequence + presentation) served at `skill://dpa-match-a-buyer/SKILL.md`.\n- Server advertises `io.modelcontextprotocol/skills` under `capabilities.extensions` alongside `resources`; `skills/list` and `skills/get` return the manifest (SHA-256 + size per file); files served via `resources/read`.\n- Keep it compact: one file, no references folder unless a real second file earns its place. Any content edit changes the digest and revokes persisted host approvals, so edits batch into version bumps.\n- Fleet presentation standard inherited by every skill: verdict first, source line verbatim from the server result, freshness stamp shown, paid rungs named only at the point they unlock something.\n"}];
// Per-server privacy page (stamped by build.py from config "privacy").
const PRIVACY = "# Privacy \u2014 Down Payment Assistance Matching MCP\n\nLast updated December 28, 2026.\n\nOperated by Class Action Hero. Contact: classactionherohq@proton.me\nMCP endpoint: https://dpa-mcp.jzeichner.workers.dev/mcp\nRegistry name: app.classactionhero/dpa-match\n\n## Cookies\n\n**This server sets no cookies.** Cloudflare, which hosts the\nserver, may set cookies under its own policy.\n\n## What the server receives when you call it\n\n- **Tool-call arguments**: the matching inputs you supply to\n  match_dpa (state, household income, home price, first-time-buyer\n  status, property type, loan type) and program filters or ids for\n  the other tools. These inputs are used only to run the match in\n  that request. This server has no accounts and does not store a\n  profile of your finances.\n- **Tool-call metadata**: per-tool and per-day call counts in\n  aggregate (fleet ToolStats store, operator-only).\n- **API key identifier, if you use a key.** Anonymous callers are\n  limited to 25 tool calls per day per IP address. A free fleet API\n  key raises the limit to 1,000 per day; keyed callers are counted\n  by a SHA-256 hash prefix of the key. The raw key is never stored\n  or logged by this server. Keys are issued at\n  https://classactionhero.app/api/ .\n\n## What the server does not do\n\nNo sale of data. No advertising or third-party trackers. No lender\nsteering and no referrals to specific lenders: the server returns\nprogram facts and rule-based matches only. Every payload carries\nthe notice: \"Program information only, not lending or financial\nadvice. Verify current terms with the program administrator.\"\n\n## Retention\n\nAggregate per-tool, per-day counts, and per-key-hash daily limit\ncounters. Matching inputs are processed in the request.\nDeletion or correction requests: classactionherohq@proton.me.\n\n## What this server's tools access\n\nmatch_dpa, search_programs, program_detail, stacking_check, and\ndpa_stats, all over a dataset of 84 published down payment\nassistance programs baked into the server. Fields a program does\nnot publish are returned as null, never estimated.\n\n## Data sources\n\nPublished program pages from the program administrators (state\nhousing finance agencies and local program administrators), listed\non the administrators' published program pages; 84 programs covering all 50\nstates plus DC, plus one nationwide program (Chenoa Fund), each\nrecord carrying its source URL and last verified date\n(2026-12-28).\n";
// Golden sample for the trust page (stamped by build.py from config
// "golden": {tool, args}; null = no sample configured).
const GOLDEN = {"tool": "match_dpa", "args": {"state": "CA", "household_income": 90000, "home_price": 600000, "first_time_buyer": true, "property_type": "single-family", "loan_type": "FHA"}};
// Audit receipts on/off for this server (config "receipts": true).
// Live only when the server also holds a RECEIPT_SIGNING_KEY secret.
const RECEIPTS_ENABLED = false;
// === END SERVER CONFIG ==============================================

const KEY_VERIFY_URL = "https://cah-api-tiers.jzeichner.workers.dev/v1/usage";
const KEY_PREFIX = "cah_live_";
const KEY_SIGNUP_URL = "https://classactionhero.app/api/";
const DATA_TTL_MS = 15 * 60 * 1000; // in-isolate cache

function todayPT() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

// === DATA LAYER (per-server: loadData + dataBlock) ===================
// loadData(env) returns the server's data handle (cached in-isolate).
// dataBlock(data) returns the runtime freshness block (counts + as-of)
// derived from the loaded data, never from baked constants.
// === END DATA LAYER ==================================================

// ---------------------------------------------------------------------------
// Result envelope: payload as text block + structuredContent, source
// line as a second text block (first block stays plain JSON so
// existing parsers are unaffected).
// ---------------------------------------------------------------------------

function envelope(payload, data) {
  return {
    ...payload,
    source: SOURCE,
    data: dataBlock(data),
    version: todayPT(),
    generated_at: new Date().toISOString(),
  };
}

function dataResult(payload, data) {
  const full = envelope(payload, data);
  return {
    content: [
      { type: "text", text: JSON.stringify(full) },
      { type: "text", text: SOURCE_LINE },
    ],
    structuredContent: full,
  };
}

// Error results intentionally have no structuredContent (see header).
function toolError(message) {
  return { content: [{ type: "text", text: message }], isError: true };
}

// ---------------------------------------------------------------------------
// Cross-server pointer engine (chassis v1.1.0, synergy spec
// cross-pointer-and-fleet-key.md). Hard rules, enforced here, not in
// per-server code:
// - AT MOST ONE pointer per result.
// - Fires only on an adjacency trigger whose declarative condition
//   checks out against the payload the server ALREADY produced (no
//   extra upstream call), or on a cap hit (capPointer below).
// - NEVER on a paid-tier result: pointers are a free/keyed-funnel
//   device. Anonymous and free-tier keyed results are eligible; any
//   other verified tier is paid and stays clean.
// - NEVER on error results.
// The line is appended AFTER the source line as its own text block.
// ---------------------------------------------------------------------------

function payloadOf(result) {
  if (result && result.structuredContent) return result.structuredContent;
  try {
    const t = result && result.content && result.content[0] &&
      result.content[0].text;
    return t ? JSON.parse(t) : null;
  } catch { return null; }
}

function fieldOf(payload, path) {
  let cur = payload;
  for (const part of String(path || "").split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = cur[part];
  }
  return cur;
}

function conditionMet(cond, payload) {
  if (!cond) return false; // no checkable condition, no pointer
  const v = fieldOf(payload, cond.field);
  if (v === undefined || v === null) return false;
  switch (cond.op) {
    case "gt": return typeof v === "number" && v > Number(cond.value);
    case "gte": return typeof v === "number" && v >= Number(cond.value);
    case "eq": return String(v) === String(cond.value);
    case "exists": return true;
    case "contains":
      return Array.isArray(v)
        ? v.map(String).includes(String(cond.value))
        : String(v).includes(String(cond.value));
    default: return false;
  }
}

function renderPointerLine(entry, payload) {
  const tpl = entry.line_template || "";
  const filled = tpl.replace(/\{([a-zA-Z0-9_.]+)\}/g, (m, f) => {
    if (f === "sibling") return entry.sibling_slug;
    const v = fieldOf(payload, f);
    return v === undefined || v === null ? m : String(v);
  });
  return filled.startsWith("Related:") ? filled : "Related: " + filled;
}

// Returns {entry, line} or null. Eligible callers: anonymous, or a
// verified FREE tier key. Paid tiers and everything else: null.
function adjacencyPointer(toolName, result, callCtx) {
  if (!Array.isArray(POINTERS) || !POINTERS.length) return null;
  if (!result || result.isError) return null;
  const tier = callCtx && callCtx.auth && callCtx.auth.tier;
  if (tier && tier !== "free") return null; // paid result stays clean
  const payload = payloadOf(result);
  if (!payload) return null;
  for (const entry of POINTERS) {
    if (!entry || !Array.isArray(entry.trigger_tools)) continue;
    if (!entry.trigger_tools.includes(toolName)) continue;
    if (Array.isArray(entry.triggers) && !entry.triggers.includes("adjacency")) continue;
    if (conditionMet(entry.condition, payload)) {
      return { entry, line: renderPointerLine(entry, payload) };
    }
  }
  return null;
}

// Cap-hit pointer (trigger T2): ONE sibling relevant to the capped
// tool, named inside the cap message. No payload exists on a cap hit,
// so no condition is evaluated; relevance is the trigger_tools match.
function capPointer(toolName) {
  if (!Array.isArray(POINTERS)) return null;
  for (const entry of POINTERS) {
    if (!entry || !Array.isArray(entry.trigger_tools)) continue;
    if (!entry.trigger_tools.includes(toolName)) continue;
    if (Array.isArray(entry.triggers) && !entry.triggers.includes("cap")) continue;
    const line = entry.cap_line || entry.line_template || "";
    if (!line) continue;
    return { entry, line: line.startsWith("Related:") ? line : "Related: " + line };
  }
  return null;
}

const FLEET_KEY_SENTENCE = "One free key, every Fleet server.";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

function envelopeSchema(props, required) {
  return {
    type: "object",
    properties: { ...props, source: { type: "string" } },
    required: [...(required || []), "source"],
    additionalProperties: true,
  };
}

// === TOOLS MODULE PLACEHOLDER (injected by build.py from tools.js) ===
// TOOLS-BEGIN
const NOTICE = "Program information only, not lending or financial advice. Verify current terms with the program administrator.";
const PROGRAMS = [{"id":"ca-calhfa-myhome","name":"CalHFA MyHome Assistance Program","administrator":"California Housing Finance Agency (CalHFA)","state":"CA","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to 3.5% of the purchase price or appraised value with a CalHFA FHA first mortgage, or up to 3% with a CalHFA conventional, VA or USDA first mortgage, whichever is less","max_assistance_amount":null,"max_assistance_percent":3.5,"income_limit":"Income limits apply and vary by county and household size; see program page","income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":["FHA","conventional","VA","USDA"],"stacking_notes":"May only be used with a CalHFA first mortgage. Homebuyer education and counseling required.","conflicts_with":["ca-calhfa-dream-for-all"],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/ca/","last_verified":"2026-12-28"},{"id":"ca-calhfa-dream-for-all","name":"California Dream For All Shared Appreciation Loan","administrator":"California Housing Finance Agency (CalHFA)","state":"CA","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to 20% of the purchase price, not to exceed $150,000","max_assistance_amount":150000,"max_assistance_percent":20,"income_limit":"Income limits apply and vary by county and household size; see program page","income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":["conventional"],"stacking_notes":"Shared appreciation loan for first generation homebuyers, used with the Dream For All Conventional first mortgage. Repay the original loan plus a share of appreciation on sale, transfer or payoff.","conflicts_with":["ca-calhfa-myhome"],"compatible_with":[],"status":"closed (2026 application portal closed March 16, 2026; no new applications)","source_url":"https://dpafinder.org/states/ca/","last_verified":"2026-12-28"},{"id":"ca-sf-dalp","name":"Downpayment Assistance Loan Program (DALP)","administrator":"City and County of San Francisco","state":"CA","scope":"San Francisco","assistance_type":"deferred loan","max_assistance":"Up to $500,000","max_assistance_amount":500000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Local San Francisco program. Local programs can often be combined with statewide assistance; ask the program administrator.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/ca/","last_verified":"2026-12-28"},{"id":"ca-la-lipa","name":"Low Income Purchase Assistance (LIPA)","administrator":"City of Los Angeles","state":"CA","scope":"Los Angeles","assistance_type":"deferred loan","max_assistance":"Up to $161,000","max_assistance_amount":161000,"max_assistance_percent":null,"income_limit":"Up to 80% of AMI; $133,250 or less for a household of 4 (2026 limits)","income_limit_amount":133250,"home_price_limit":956465,"first_time_buyer_required":true,"min_credit_score":660,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/ca/","last_verified":"2026-12-28"},{"id":"ca-orange-map","name":"Mortgage Assistance Program (MAP)","administrator":"Orange County","state":"CA","scope":"Orange County","assistance_type":"deferred loan","max_assistance":"Up to $120,000 at 80% AMI, or $80,000 at 120% AMI","max_assistance_amount":120000,"max_assistance_percent":null,"income_limit":"$148,850 at 80% AMI or $166,300 at 120% AMI for a household of 4","income_limit_amount":148850,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/ca/","last_verified":"2026-12-28"},{"id":"ca-sd-fthb","name":"First-Time Homebuyer Programs","administrator":"City of San Diego","state":"CA","scope":"San Diego","assistance_type":"deferred loan","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Class and pre purchase counseling required.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/ca/","last_verified":"2026-12-28"},{"id":"tx-tdhca-my-first-texas-home","name":"My First Texas Home","administrator":"Texas Department of Housing and Community Affairs (TDHCA)","state":"TX","scope":"statewide","assistance_type":"deferred loan","max_assistance":"2% to 5% of the total loan amount, subject to availability","max_assistance_amount":null,"max_assistance_percent":5,"income_limit":"Income limits apply and vary by county and household size; see program page","income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":620,"property_types":["single-family","condo","townhome","manufactured"],"owner_occupied_required":true,"loan_types":["FHA","VA","USDA"],"stacking_notes":"0% interest second lien offered as a 30 year deferred repayable loan or a 3 year deferred forgivable loan, used with a TDHCA first mortgage. First time buyer rule waived for qualified veterans and in Qualified Targeted Census Tracts.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/tx/","last_verified":"2026-12-28"},{"id":"tx-san-antonio-hip80","name":"Homeownership Incentive Program HIP 80","administrator":"City of San Antonio","state":"TX","scope":"San Antonio","assistance_type":"forgivable loan","max_assistance":"$1,000 to $30,000","max_assistance_amount":30000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":[],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"0% forgivable loan.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/tx/","last_verified":"2026-12-28"},{"id":"tx-san-antonio-hip120","name":"Homeownership Incentive Program HIP 120","administrator":"City of San Antonio","state":"TX","scope":"San Antonio","assistance_type":"forgivable loan","max_assistance":"$1,000 to $15,000","max_assistance_amount":15000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":[],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/tx/","last_verified":"2026-12-28"},{"id":"tx-fort-worth-hap","name":"Homebuyer Assistance Program","administrator":"City of Fort Worth","state":"TX","scope":"Fort Worth","assistance_type":"forgivable loan","max_assistance":"Up to $25,000","max_assistance_amount":25000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":[],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Forgiven after living in the home 10 years; up to $14,999 forgiven after five years.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/tx/","last_verified":"2026-12-28"},{"id":"tx-el-paso-welcome-home","name":"Welcome Home Program","administrator":"City of El Paso","state":"TX","scope":"El Paso","assistance_type":"grant","max_assistance":"Up to 5% of the purchase price","max_assistance_amount":null,"max_assistance_percent":5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":[],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/tx/","last_verified":"2026-12-28"},{"id":"tx-dallas-hap","name":"Homebuyer Assistance Program","administrator":"City of Dallas","state":"TX","scope":"Dallas","assistance_type":"deferred loan","max_assistance":"Up to $60,000 in High Opportunity Areas and up to $50,000 elsewhere","max_assistance_amount":60000,"max_assistance_percent":null,"income_limit":"At or below 80% of AMI","income_limit_amount":null,"home_price_limit":342000,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/tx/","last_verified":"2026-12-28"},{"id":"tx-austin-dpa","name":"Down Payment Assistance Program","administrator":"City of Austin","state":"TX","scope":"Austin","assistance_type":"deferred loan","max_assistance":"Up to $88,000 or 20% of the sales price","max_assistance_amount":88000,"max_assistance_percent":20,"income_limit":null,"income_limit_amount":null,"home_price_limit":440000,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/tx/","last_verified":"2026-12-28"},{"id":"co-chfa-grant","name":"CHFA Down Payment Assistance Grant","administrator":"Colorado Housing and Finance Authority (CHFA)","state":"CO","scope":"statewide","assistance_type":"grant","max_assistance":"Up to the lesser of $25,000 or 3% of the first mortgage","max_assistance_amount":25000,"max_assistance_percent":3,"income_limit":"Income limits apply and vary by county and household size; see program page","income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":false,"min_credit_score":620,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Must pair with a CHFA first mortgage. CHFA states borrowers can use either the Down Payment Assistance Grant or the Down Payment Assistance Second Mortgage Loan, not both. Higher first mortgage interest rates apply. $1,000 minimum borrower contribution.","conflicts_with":["co-chfa-second-mortgage"],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/co/","last_verified":"2026-12-28"},{"id":"co-chfa-second-mortgage","name":"CHFA Down Payment Assistance Second Mortgage Loan","administrator":"Colorado Housing and Finance Authority (CHFA)","state":"CO","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to the lesser of $25,000 or 4% of the first mortgage","max_assistance_amount":25000,"max_assistance_percent":4,"income_limit":"Income limits apply and vary by county and household size; see program page","income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":false,"min_credit_score":620,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Must pair with a CHFA first mortgage. CHFA states borrowers can use either the Down Payment Assistance Grant or the Down Payment Assistance Second Mortgage Loan, not both. Repayment deferred until payoff of the first mortgage, sale, refinance, or the home is no longer the primary residence.","conflicts_with":["co-chfa-grant"],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/co/","last_verified":"2026-12-28"},{"id":"dc-dhcd-hpap","name":"Home Purchase Assistance Program (HPAP)","administrator":"DC Department of Housing and Community Development (DHCD)","state":"DC","scope":"districtwide","assistance_type":"deferred loan","max_assistance":"Up to $202,000 in gap financing plus up to $4,000 in closing cost assistance (per the July 2026 HPAP table)","max_assistance_amount":202000,"max_assistance_percent":null,"income_limit":"Assistance amounts depend on income, household size and assets; repayment terms differ below 80% of AMI versus 80% to 110% of MFI","income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family","condo"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Interest free loan subordinate to a private first trust mortgage. HPAP does not accept seller backed mortgage financing. For borrowers below 80% of AMI the loan is deferred until sale, refinance for equity, or the home is no longer the primary residence.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/dc/","last_verified":"2026-12-28"},{"id":"fl-florida-assist","name":"Florida Assist (FL Assist)","administrator":"Florida Housing Finance Corporation","state":"FL","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to $10,000","max_assistance_amount":10000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":640,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"0% non amortizing deferred second mortgage, due on sale, transfer, refinance, payoff of the first mortgage or move out. Only with a Florida Housing first mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/fl/","last_verified":"2026-12-28"},{"id":"fl-hlp-second","name":"Florida Homeownership Loan Program (FL HLP) Second Mortgage","administrator":"Florida Housing Finance Corporation","state":"FL","scope":"statewide","assistance_type":"amortizing second","max_assistance":"$12,500","max_assistance_amount":12500,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":640,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"3% fully amortizing 30 year second mortgage with a monthly payment. Only with a Florida Housing first mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/fl/","last_verified":"2026-12-28"},{"id":"fl-hometown-heroes","name":"Florida Hometown Heroes","administrator":"Florida Housing Finance Corporation","state":"FL","scope":"statewide","assistance_type":"deferred loan","max_assistance":"5% of the first mortgage, minimum $10,000, maximum $35,000","max_assistance_amount":35000,"max_assistance_percent":5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":["FHA","VA","USDA","conventional"],"stacking_notes":"For first time, income qualified buyers employed full time by a Florida based employer in eligible fields, plus servicemembers and veterans. 0% non amortizing 30 year deferred second mortgage; the official page states the loan is not forgivable.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/fl/","last_verified":"2026-12-28"},{"id":"fl-tampa-dare-to-own","name":"Dare to Own the Dream","administrator":"City of Tampa","state":"FL","scope":"Tampa","assistance_type":"forgivable loan","max_assistance":"Up to $50,000, based on income","max_assistance_amount":50000,"max_assistance_percent":null,"income_limit":"50.01% to 140% of AMI (below 50% is not eligible)","income_limit_amount":null,"home_price_limit":450000,"first_time_buyer_required":true,"min_credit_score":600,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/fl/","last_verified":"2026-12-28"},{"id":"fl-miami-dade-dpa","name":"Homebuyer Down Payment Assistance Program","administrator":"Miami-Dade County","state":"FL","scope":"Miami-Dade County","assistance_type":"deferred loan","max_assistance":"Up to $35,000","max_assistance_amount":35000,"max_assistance_percent":null,"income_limit":"Under $136,500 for a household of four (see county chart for other sizes)","income_limit_amount":136500,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/fl/","last_verified":"2026-12-28"},{"id":"fl-hillsborough-first-dpa","name":"Hillsborough First DPA","administrator":"Hillsborough County","state":"FL","scope":"Hillsborough County","assistance_type":"forgivable loan","max_assistance":"Up to $15,000","max_assistance_amount":15000,"max_assistance_percent":null,"income_limit":"$59,800 for 1 to 2 people, or $68,770 for 3 or more people","income_limit_amount":59800,"home_price_limit":253809,"first_time_buyer_required":true,"min_credit_score":640,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/fl/","last_verified":"2026-12-28"},{"id":"fl-st-petersburg-dpa","name":"Housing Down Payment Assistance Program","administrator":"City of St. Petersburg","state":"FL","scope":"St. Petersburg","assistance_type":"forgivable loan","max_assistance":"20% of the sales price plus $5,000 for closing costs, up to $75,000","max_assistance_amount":75000,"max_assistance_percent":20,"income_limit":"Up to 140% of area median income (funding above 80% is limited)","income_limit_amount":null,"home_price_limit":544233,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/fl/","last_verified":"2026-12-28"},{"id":"ny-sonyma-dpal","name":"SONYMA Down Payment Assistance Loan (DPAL)","administrator":"State of New York Mortgage Agency (SONYMA)","state":"NY","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"Greater of $3,000 or 3% of the purchase price, up to $15,000","max_assistance_amount":15000,"max_assistance_percent":3,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family","condo","townhome"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"0% interest, no monthly payments, forgiven after 10 years; part may be repaid if you sell or refinance within the first 10 years. May only be used with a SONYMA mortgage. SONYMA will not allow the DPAL to be subordinate to another mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/ny/","last_verified":"2026-12-28"},{"id":"ny-sonyma-dpal-plus-2026","name":"SONYMA DPAL PLUS 2026","administrator":"State of New York Mortgage Agency (SONYMA)","state":"NY","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to $30,000","max_assistance_amount":30000,"max_assistance_percent":null,"income_limit":"Maximum household income is 60% of Area Median Income","income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Limited enhanced down payment assistance loan, first come first served until funds are depleted. When used with other subsidies or grants, DPAL PLUS 2026 must be applied after the others. Originated by SONYMA participating lenders.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/ny/","last_verified":"2026-12-28"},{"id":"ny-nyc-homefirst","name":"HomeFirst Down Payment Assistance Program","administrator":"New York City Department of Housing Preservation and Development (HPD)","state":"NY","scope":"New York City","assistance_type":"forgivable loan","max_assistance":"Up to $100,000","max_assistance_amount":100000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family","condo"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/ny/","last_verified":"2026-12-28"},{"id":"ny-yonkers-own-in-yonkers","name":"Own in Yonkers","administrator":"City of Yonkers","state":"NY","scope":"Yonkers","assistance_type":"forgivable loan","max_assistance":"Up to 19% of the purchase price","max_assistance_amount":null,"max_assistance_percent":19,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":[],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Forgiven after 5 years.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/states/ny/","last_verified":"2026-12-28"},{"id":"us-chenoa-fund","name":"Chenoa Fund","administrator":"CBC Mortgage Agency","state":"US","scope":"nationwide (all states except New York)","assistance_type":"forgivable loan","max_assistance":"3.5% or 5% of the purchase price or appraised value, whichever is less","max_assistance_amount":null,"max_assistance_percent":5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":false,"min_credit_score":600,"property_types":["single-family","townhome","condo","manufactured"],"owner_occupied_required":true,"loan_types":["FHA"],"stacking_notes":"Second mortgage paired with an FHA first mortgage only. Forgivable option is 0% interest with no monthly payment and is forgiven after 36 on time payments at 3.5% assistance or 120 on time payments at 5% assistance; a repayable 10 year option also exists. No income limit and no first time buyer requirement on the program. Not available in New York.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://fthbpros.com/down-payment-assistance/","last_verified":"2026-12-28"},{"id":"al-ahfa-step-up","name":"Step Up Down Payment Assistance","administrator":"Alabama Housing Finance Authority (AHFA)","state":"AL","scope":"statewide","assistance_type":"amortizing second","max_assistance":"Up to $10,000","max_assistance_amount":10000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ak-ahfc-closing-cost","name":"Closing Cost Assistance","administrator":"Alaska Housing Finance Corporation (AHFC)","state":"AK","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to $10,000","max_assistance_amount":10000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ar-adfa-move-up-dpa","name":"ADFA Move-Up Down Payment Assistance","administrator":"Arkansas Development Finance Authority (ADFA)","state":"AR","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"Up to $10,000","max_assistance_amount":10000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"az-home-plus","name":"HOME Plus Down Payment Assistance","administrator":"Arizona Industrial Development Authority","state":"AZ","scope":"statewide","assistance_type":"grant","max_assistance":"Up to 5% of the loan amount (state guide lists Arizona assistance up to 5% / $20,000)","max_assistance_amount":null,"max_assistance_percent":5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":false,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ct-chfa-dap","name":"Down Payment Assistance Program (DAP) Loan","administrator":"Connecticut Housing Finance Authority (CHFA)","state":"CT","scope":"statewide","assistance_type":"amortizing second","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Connecticut guide listing covers the DAP Loan and Time To Own together at up to $20,000; see program page for the DAP amount.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ct-chfa-time-to-own","name":"Time To Own","administrator":"Connecticut Housing Finance Authority (CHFA)","state":"CT","scope":"statewide","assistance_type":"forgivable loan","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Connecticut guide listing covers the DAP Loan and Time To Own together at up to $20,000; see program page for the Time To Own amount.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"de-dsha-preferred-plus","name":"Preferred Plus Down Payment Assistance","administrator":"Delaware State Housing Authority (DSHA)","state":"DE","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"2% to 5% of the loan amount","max_assistance_amount":null,"max_assistance_percent":5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ga-georgia-dream-standard","name":"Georgia Dream Standard Down Payment Assistance","administrator":"Georgia Department of Community Affairs (Georgia Dream)","state":"GA","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to $10,000, capped at 5% of the purchase price","max_assistance_amount":10000,"max_assistance_percent":5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Deferred non forgivable second mortgage paired with a Georgia Dream first mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"hi-hhfdc-hale-kamaaina","name":"Hale Kamaaina Mortgage Program Down Payment Assistance","administrator":"Hawaii Housing Finance and Development Corporation (HHFDC)","state":"HI","scope":"statewide","assistance_type":"deferred loan","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"},{"id":"id-ihfa-dpa","name":"Down Payment and Closing Cost Assistance","administrator":"Idaho Housing and Finance Association","state":"ID","scope":"statewide","assistance_type":"amortizing second","max_assistance":"Up to 3.5% of the loan amount","max_assistance_amount":null,"max_assistance_percent":3.5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"il-ihda-access-forgivable","name":"IHDA Access Forgivable","administrator":"Illinois Housing Development Authority (IHDA)","state":"IL","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"Up to $6,000","max_assistance_amount":6000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Forgiven over 10 years when conditions are met. Paired with an IHDA first mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"il-ihda-access-deferred","name":"IHDA Access Deferred","administrator":"Illinois Housing Development Authority (IHDA)","state":"IL","scope":"statewide","assistance_type":"deferred loan","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Paired with an IHDA first mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"},{"id":"il-ihda-access-repayable","name":"IHDA Access Repayable","administrator":"Illinois Housing Development Authority (IHDA)","state":"IL","scope":"statewide","assistance_type":"amortizing second","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Paired with an IHDA first mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"},{"id":"in-ihcda-next-home","name":"Next Home","administrator":"Indiana Housing and Community Development Authority (IHCDA)","state":"IN","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"Up to 3.5% of the loan amount","max_assistance_amount":null,"max_assistance_percent":3.5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ia-ifa-military","name":"Military Homeownership Assistance Program","administrator":"Iowa Finance Authority (IFA)","state":"IA","scope":"statewide","assistance_type":"grant","max_assistance":"$5,000","max_assistance_amount":5000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"For service members and veterans. IFA states it can be combined with FirstHome and Homes for Iowans.","conflicts_with":[],"compatible_with":["ia-ifa-firsthome-plus"],"status":"offered","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"},{"id":"ia-ifa-firsthome-plus","name":"FirstHome Plus Down Payment Assistance","administrator":"Iowa Finance Authority (IFA)","state":"IA","scope":"statewide","assistance_type":"grant","max_assistance":"Up to $2,500","max_assistance_amount":2500,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ks-khrc-first-time","name":"First Time Homebuyer Program","administrator":"Kansas Housing Resources Corporation (KHRC)","state":"KS","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"Up to 4% of the loan amount","max_assistance_amount":null,"max_assistance_percent":4,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ky-khc-dpa","name":"KHC Down Payment Assistance","administrator":"Kentucky Housing Corporation (KHC)","state":"KY","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"Up to $10,000","max_assistance_amount":10000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"la-lhc-market-rate-gnma","name":"Market Rate GNMA Down Payment Assistance","administrator":"Louisiana Housing Corporation (LHC)","state":"LA","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"Up to 4% of the loan amount","max_assistance_amount":null,"max_assistance_percent":4,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":["FHA","VA","USDA"],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"me-mainehousing-advantage","name":"First Home Loan Advantage","administrator":"MaineHousing","state":"ME","scope":"statewide","assistance_type":"grant","max_assistance":"Up to $5,000","max_assistance_amount":5000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"md-mmp-1st-time-advantage","name":"Maryland Mortgage Program 1st Time Advantage","administrator":"Maryland Department of Housing and Community Development (DHCD)","state":"MD","scope":"statewide","assistance_type":"deferred loan","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ma-masshousing-dpa","name":"MassHousing Down Payment Assistance","administrator":"MassHousing","state":"MA","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to $30,000","max_assistance_amount":30000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Deferred second loan at 0% interest per the state guide.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"mi-mshda-mi-10k","name":"MI 10K DPA Loan","administrator":"Michigan State Housing Development Authority (MSHDA)","state":"MI","scope":"statewide","assistance_type":"amortizing second","max_assistance":"Up to $10,000","max_assistance_amount":10000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"},{"id":"mn-mnhousing-deferred-payment","name":"Deferred Payment Loan","administrator":"Minnesota Housing","state":"MN","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to $18,000 (state guide cap across Minnesota Housing DPA loans)","max_assistance_amount":18000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Paired with a Minnesota Housing Start Up or Step Up first mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"mn-mnhousing-monthly-payment","name":"Monthly Payment Loan","administrator":"Minnesota Housing","state":"MN","scope":"statewide","assistance_type":"amortizing second","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Paired with a Minnesota Housing Start Up or Step Up first mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"},{"id":"ms-mhc-smart-solution","name":"Smart Solution Down Payment Assistance","administrator":"Mississippi Home Corporation (MHC)","state":"MS","scope":"statewide","assistance_type":"grant","max_assistance":"Up to 3% of the loan amount","max_assistance_amount":null,"max_assistance_percent":3,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"mo-mhdc-cash-assistance","name":"Cash Assistance Loan","administrator":"Missouri Housing Development Commission (MHDC)","state":"MO","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"Up to 4% of the loan amount","max_assistance_amount":null,"max_assistance_percent":4,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"mt-montana-bond-advantage","name":"Bond Advantage Down Payment Assistance","administrator":"Montana Housing (Board of Housing)","state":"MT","scope":"statewide","assistance_type":"amortizing second","max_assistance":"Up to 5% of the loan amount","max_assistance_amount":null,"max_assistance_percent":5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"nc-nchfa-1st-home-advantage","name":"NC 1st Home Advantage Down Payment","administrator":"North Carolina Housing Finance Agency (NCHFA)","state":"NC","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"$15,000","max_assistance_amount":15000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"For eligible first time buyers and military veterans, through NCHFA participating lenders.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://fthbpros.com/down-payment-assistance/","last_verified":"2026-12-28"},{"id":"nc-nchfa-home-advantage-dpa","name":"NC Home Advantage Mortgage Down Payment Assistance","administrator":"North Carolina Housing Finance Agency (NCHFA)","state":"NC","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"Up to 3% of the loan amount","max_assistance_amount":null,"max_assistance_percent":3,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":false,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"For first time and move up buyers, through NCHFA participating lenders.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"nd-ndhfa-dca","name":"Down Payment and Closing Cost Assistance (DCA)","administrator":"North Dakota Housing Finance Agency (NDHFA)","state":"ND","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to $16,000 (state guide cap across NDHFA DCA and Start assistance)","max_assistance_amount":16000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ne-nifa-homebuyer-assistance","name":"Homebuyer Assistance","administrator":"Nebraska Investment Finance Authority (NIFA)","state":"NE","scope":"statewide","assistance_type":"grant","max_assistance":"Up to 5% of the loan amount","max_assistance_amount":null,"max_assistance_percent":5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"nh-nhhousing-home-flex-plus","name":"Home Flex Plus Down Payment Assistance","administrator":"New Hampshire Housing","state":"NH","scope":"statewide","assistance_type":"amortizing second","max_assistance":"Up to $10,000","max_assistance_amount":10000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"nh-nhhousing-cash-dpa","name":"NH Housing Cash Downpayment Assistance","administrator":"New Hampshire Housing","state":"NH","scope":"statewide","assistance_type":"deferred loan","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"},{"id":"nj-njhmfa-dpa","name":"NJHMFA First-Time Homebuyer Down Payment Assistance","administrator":"New Jersey Housing and Mortgage Finance Agency (NJHMFA)","state":"NJ","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"Up to $15,000","max_assistance_amount":15000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"nm-mfa-firstdown","name":"FirstDown","administrator":"New Mexico Mortgage Finance Authority (MFA)","state":"NM","scope":"statewide","assistance_type":"amortizing second","max_assistance":"Up to $8,000","max_assistance_amount":8000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"nm-mfa-homenow","name":"HomeNow","administrator":"New Mexico Mortgage Finance Authority (MFA)","state":"NM","scope":"statewide","assistance_type":"deferred loan","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"},{"id":"oh-ohfa-your-choice","name":"Your Choice! Down Payment Assistance","administrator":"Ohio Housing Finance Agency (OHFA)","state":"OH","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"2.5% or 5% of the purchase price","max_assistance_amount":null,"max_assistance_percent":5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":640,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Buyer chooses 2.5% or 5% of the purchase price as down payment assistance with an OHFA first mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ok-ohfa-dpa","name":"OHFA Homebuyer Down Payment and Closing Cost Assistance","administrator":"Oklahoma Housing Finance Agency (OHFA)","state":"OK","scope":"statewide","assistance_type":"amortizing second","max_assistance":"3.5% of the total loan amount","max_assistance_amount":null,"max_assistance_percent":3.5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Paired with an OHFA first mortgage (GOLD or DREAM program).","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"or-ohcs-dpa","name":"OHCS Down Payment Assistance","administrator":"Oregon Housing and Community Services (OHCS)","state":"OR","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to $15,000 (state guide cap for Oregon Bond assistance)","max_assistance_amount":15000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":640,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"pa-phfa-kfit","name":"K-FIT Forgivable Loan","administrator":"Pennsylvania Housing Finance Agency (PHFA)","state":"PA","scope":"statewide","assistance_type":"forgivable loan","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":620,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Paired with a PHFA Keystone first mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"pa-phfa-homestead","name":"HOMEstead Down Payment and Closing Cost Assistance","administrator":"Pennsylvania Housing Finance Agency (PHFA)","state":"PA","scope":"statewide","assistance_type":"forgivable loan","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":620,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ri-rihousing-15kdpa","name":"15kDPA","administrator":"RIHousing","state":"RI","scope":"statewide","assistance_type":"deferred loan","max_assistance":"$15,000","max_assistance_amount":15000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"},{"id":"ri-rihousing-extra-assistance","name":"Extra Assistance Down Payment Assistance","administrator":"RIHousing","state":"RI","scope":"statewide","assistance_type":"grant","max_assistance":"Up to $17,500","max_assistance_amount":17500,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":620,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"sc-schousing-palmetto","name":"Palmetto Home Advantage DPA","administrator":"South Carolina State Housing Finance and Development Authority (SC Housing)","state":"SC","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"Up to 4% of the loan amount","max_assistance_amount":null,"max_assistance_percent":4,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":640,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"sd-sdhda-give-me-five","name":"Give Me Five","administrator":"South Dakota Housing (SDHDA)","state":"SD","scope":"statewide","assistance_type":"forgivable loan","max_assistance":"5% of the first mortgage amount","max_assistance_amount":null,"max_assistance_percent":5,"income_limit":"Buyers must meet SD Housing income limits","income_limit_amount":null,"home_price_limit":410000,"first_time_buyer_required":true,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Second mortgage at 0% interest with no monthly payments, forgiven after five years of living in the home as a principal residence. Used with an SD Housing first mortgage, for a limited time through participating lenders.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"},{"id":"sd-sdhda-fixed-rate-plus","name":"Fixed Rate Plus","administrator":"South Dakota Housing (SDHDA)","state":"SD","scope":"statewide","assistance_type":"deferred loan","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"},{"id":"tn-thda-great-choice-plus","name":"Great Choice Plus Down Payment Assistance","administrator":"Tennessee Housing Development Agency (THDA)","state":"TN","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to $8,000 (state guide cap)","max_assistance_amount":8000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":640,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"Paired with a THDA Great Choice first mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"ut-uhc-dpa","name":"UHC Down Payment Assistance","administrator":"Utah Housing Corporation (UHC)","state":"UT","scope":"statewide","assistance_type":"amortizing second","max_assistance":"Up to 4% of the loan amount","max_assistance_amount":null,"max_assistance_percent":4,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":660,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"va-virginia-housing-dpa-grant","name":"Down Payment Assistance Grant","administrator":"Virginia Housing","state":"VA","scope":"statewide","assistance_type":"grant","max_assistance":"Up to 2.5% of the loan amount (state guide cap across the DPA Grant and Plus Second Mortgage)","max_assistance_amount":null,"max_assistance_percent":2.5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":true,"min_credit_score":620,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"va-virginia-housing-plus-second","name":"Plus Second Mortgage","administrator":"Virginia Housing","state":"VA","scope":"statewide","assistance_type":"amortizing second","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":620,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"vt-vhfa-assist","name":"VHFA ASSIST","administrator":"Vermont Housing Finance Agency (VHFA)","state":"VT","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to $15,000","max_assistance_amount":15000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":640,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"wa-wshfc-home-advantage-dpa","name":"Home Advantage Down Payment Assistance","administrator":"Washington State Housing Finance Commission (WSHFC)","state":"WA","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to 5% of the loan amount","max_assistance_amount":null,"max_assistance_percent":5,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":false,"min_credit_score":620,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"0% interest second loan due on sale or refinance, paired with a WSHFC Home Advantage first mortgage.","conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"wi-wheda-capital-access","name":"Capital Access Down Payment Assistance","administrator":"Wisconsin Housing and Economic Development Authority (WHEDA)","state":"WI","scope":"statewide","assistance_type":"deferred loan","max_assistance":null,"max_assistance_amount":null,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":"0.00% APR, no monthly payments for the life of the loan; pays in full when the first mortgage pays off. Property must be in a high housing need area.","conflicts_with":[],"compatible_with":[],"status":"paused (WHEDA Lender Update 2026-9: all Capital Access DPA funds reserved, program paused until more funds become available)","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"},{"id":"wv-wvhdf-homeownership-dpa","name":"Homeownership Program Down Payment Assistance","administrator":"West Virginia Housing Development Fund (WVHDF)","state":"WV","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to $10,000","max_assistance_amount":10000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://simplifiedloancalc.com/down-payment-assistance-by-state.html","last_verified":"2026-12-28"},{"id":"wy-wcda-homestretch","name":"Home$tretch Down Payment Assistance","administrator":"Wyoming Community Development Authority (WCDA)","state":"WY","scope":"statewide","assistance_type":"deferred loan","max_assistance":"Up to $15,000","max_assistance_amount":15000,"max_assistance_percent":null,"income_limit":null,"income_limit_amount":null,"home_price_limit":null,"first_time_buyer_required":null,"min_credit_score":null,"property_types":["single-family"],"owner_occupied_required":true,"loan_types":[],"stacking_notes":null,"conflicts_with":[],"compatible_with":[],"status":"offered","source_url":"https://dpafinder.org/","last_verified":"2026-12-28"}];
let _dataCache = null;
async function loadData(env) {
  if (!_dataCache) _dataCache = { programs: PROGRAMS, notice: NOTICE };
  return _dataCache;
}
function dataBlock(data) {
  const ps = (data && data.programs) || [];
  const states = [...new Set(ps.map((p) => p.state))].sort();
  const offered = ps.filter((p) => p.status === "offered").length;
  return {
    programs: ps.length,
    programs_offered: offered,
    states: states.filter((s) => s !== "US").length,
    jurisdictions: states,
    last_verified: "2026-12-28",
    notice: NOTICE,
  };
}
async function dataBlockSafe(env) {
  try {
    const d = await loadData(env);
    return dataBlock(d);
  } catch (e) {
    return { programs: 0, error: String((e && e.message) || e) };
  }
}

const TYPE_RANK = { grant: 0, "forgivable loan": 1, "deferred loan": 2, "amortizing second": 3 };

function isOffered(p) { return p.status === "offered"; }

function scopeRank(p) {
  if (p.state === "US" || p.scope === "statewide" || p.scope === "districtwide") return 0;
  return 1;
}

function evaluateMatch(p, args) {
  const reasons = [];
  const unknown = [];
  const state = String(args.state || "").toUpperCase();
  if (p.state === "US") {
    if (/except New York/i.test(p.scope) && state === "NY") return null;
    reasons.push("Nationwide program that also serves " + state);
  } else {
    reasons.push("Program serves state " + p.state);
  }
  if (scopeRank(p) === 1) reasons.push("Local program for " + p.scope + "; confirm the property is in that area");
  if (args.first_time_buyer !== undefined && args.first_time_buyer !== null) {
    if (p.first_time_buyer_required === true && !args.first_time_buyer) return null;
    if (p.first_time_buyer_required === true) reasons.push("First time buyer requirement is met");
    else if (p.first_time_buyer_required === false) reasons.push("No first time buyer requirement");
    else unknown.push("first_time_buyer_required not published for this program");
  }
  if (args.household_income !== undefined && args.household_income !== null) {
    if (p.income_limit_amount !== null && p.income_limit_amount !== undefined) {
      if (args.household_income > p.income_limit_amount) return null;
      reasons.push("Household income is at or under the published income limit of $" + p.income_limit_amount);
    } else if (p.income_limit) {
      unknown.push("income limit is published as text only (" + p.income_limit + "); numeric check not possible");
    } else {
      unknown.push("income limit not published for this program");
    }
  }
  if (args.home_price !== undefined && args.home_price !== null) {
    if (p.home_price_limit !== null && p.home_price_limit !== undefined) {
      if (args.home_price > p.home_price_limit) return null;
      reasons.push("Home price is at or under the published home price limit of $" + p.home_price_limit);
    } else {
      unknown.push("home price limit not published for this program");
    }
  }
  if (args.property_type) {
    const pt = String(args.property_type).toLowerCase();
    if (p.property_types && p.property_types.length) {
      if (!p.property_types.map((x) => x.toLowerCase()).includes(pt)) return null;
      reasons.push("Property type " + pt + " is in the published property types");
    } else {
      unknown.push("property types not published for this program");
    }
  }
  if (args.loan_type) {
    const lt = String(args.loan_type).toLowerCase();
    if (p.loan_types && p.loan_types.length) {
      if (!p.loan_types.map((x) => x.toLowerCase()).includes(lt)) return null;
      reasons.push("Published loan type compatibility includes " + lt);
    } else {
      unknown.push("loan type compatibility not published for this program");
    }
  }
  if (p.min_credit_score !== null && p.min_credit_score !== undefined) {
    reasons.push("Published minimum credit score is " + p.min_credit_score + " (buyer score was not provided, so it was not checked)");
  }
  return { reasons, unknown };
}

function effectiveAmount(p, homePrice) {
  if (p.max_assistance_amount) return p.max_assistance_amount;
  if (p.max_assistance_percent && homePrice) return Math.round((p.max_assistance_percent / 100) * homePrice);
  return 0;
}

function liteRecord(p) {
  return {
    program_id: p.id, name: p.name, administrator: p.administrator, state: p.state,
    scope: p.scope, assistance_type: p.assistance_type, max_assistance: p.max_assistance,
    income_limit: p.income_limit, first_time_buyer_required: p.first_time_buyer_required,
    min_credit_score: p.min_credit_score, status: p.status, source_url: p.source_url,
    last_verified: p.last_verified,
  };
}

const TOOLS = {
  match_dpa: {
    title: "Match a buyer to down payment assistance programs",
    example: 'match_dpa with {"state":"CA","household_income":90000,"home_price":600000,"first_time_buyer":true,"property_type":"single-family","loan_type":"FHA"}',
    description: "What down payment assistance can this buyer actually get? Give one state (required) plus the buyer facts you have — household income, home price, first-time buyer status, property type, loan type — and get a verdict first (match count and the top match), then ranked matches with the reason each program matched and the fields that are unknown because the administrator did not publish them. Closed or paused programs are excluded and counted separately. Program facts only: no lender steering, no lending advice. Use search_programs instead to browse programs by state or keyword without a buyer profile, program_detail for one program's full terms, and stacking_check to test whether chosen programs can be combined.",
    inputSchema: {
      type: "object",
      properties: {
        state: { type: "string", description: "Two letter state code, for example CA or TX. DC is supported." },
        household_income: { type: "number", description: "Annual household income in dollars, if known." },
        home_price: { type: "number", description: "Purchase price in dollars, if known." },
        first_time_buyer: { type: "boolean", description: "True if the buyer has not owned a home in the past three years." },
        property_type: { type: "string", description: "One of single-family, condo, townhome, multi 2-4 unit, manufactured." },
        loan_type: { type: "string", description: "First mortgage type: FHA, VA, USDA or conventional." },
      },
      required: ["state"],
      additionalProperties: false,
    },
    outputSchema: envelopeSchema({
      notice: { type: "string" }, verdict: { type: "string" },
      count: { type: "integer" }, matches: { type: "array" },
      excluded_not_offered_count: { type: "integer" },
    }, ["notice", "verdict", "count"]),
    annotations: READ_ONLY,
    async run(args, data) {
      const state = String(args.state || "").toUpperCase();
      if (!state) return toolError("state is required, for example CA");
      const inState = data.programs.filter((p) => p.state === state || p.state === "US");
      const offered = inState.filter(isOffered);
      const matched = [];
      for (const p of offered) {
        const ev = evaluateMatch(p, { ...args, state });
        if (ev) matched.push({ p, ev });
      }
      matched.sort((a, b) =>
        scopeRank(a.p) - scopeRank(b.p) ||
        (TYPE_RANK[a.p.assistance_type] ?? 4) - (TYPE_RANK[b.p.assistance_type] ?? 4) ||
        effectiveAmount(b.p, args.home_price) - effectiveAmount(a.p, args.home_price));
      const matches = matched.map(({ p, ev }) => ({
        ...liteRecord(p),
        matched_reasons: ev.reasons,
        unknown_fields: ev.unknown,
      }));
      const verdict = matches.length
        ? matches.length + " matching program(s) found for state " + state + ". Top match: " + matches[0].name + " (" + matches[0].administrator + ")."
        : "No matching programs found in this dataset for state " + state + " with the facts provided. This is an honest empty result: no program in the dataset satisfied every published rule that could be checked. Try removing a filter, or check the state housing finance agency for programs not yet in this dataset.";
      return dataResult({
        notice: data.notice, verdict, count: matches.length, matches,
        excluded_not_offered_count: inState.length - offered.length,
        input: { state, household_income: args.household_income ?? null, home_price: args.home_price ?? null, first_time_buyer: args.first_time_buyer ?? null, property_type: args.property_type ?? null, loan_type: args.loan_type ?? null },
      }, data);
    },
  },

  search_programs: {
    title: "Search down payment assistance programs",
    example: 'search_programs with {"state":"FL","assistance_type":"forgivable loan"}',
    description: "Which down payment assistance programs exist in this state, of this type? Browses the dataset without buyer matching: filter by state, by assistance type (grant, forgivable loan, deferred loan, amortizing second), and by whether a first-time buyer is required. Returns a verdict with the count, then the matching program records with status, published maximum assistance, and source URL for each.",
    inputSchema: {
      type: "object",
      properties: {
        state: { type: "string", description: "Two letter state code to filter by." },
        assistance_type: { type: "string", description: "grant, forgivable loan, deferred loan or amortizing second." },
        first_time_buyer_required: { type: "boolean", description: "Filter to programs that do or do not require a first time buyer." },
      },
      additionalProperties: false,
    },
    outputSchema: envelopeSchema({
      notice: { type: "string" }, verdict: { type: "string" },
      count: { type: "integer" }, programs: { type: "array" },
    }, ["notice", "verdict", "count"]),
    annotations: READ_ONLY,
    async run(args, data) {
      let out = data.programs.slice();
      if (args.state) out = out.filter((p) => p.state === String(args.state).toUpperCase() || p.state === "US");
      if (args.assistance_type) out = out.filter((p) => p.assistance_type === String(args.assistance_type).toLowerCase());
      if (args.first_time_buyer_required !== undefined && args.first_time_buyer_required !== null) {
        out = out.filter((p) => p.first_time_buyer_required === args.first_time_buyer_required);
      }
      out.sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name));
      return dataResult({
        notice: data.notice,
        verdict: out.length + " program(s) match the search filters.",
        count: out.length,
        programs: out.map(liteRecord),
      }, data);
    },
  },

  program_detail: {
    title: "Get the full record for one program",
    example: 'program_detail with {"program_id":"ca-calhfa-myhome"}',
    description: "What are this program's exact rules and limits? Returns the complete normalized record for one down payment assistance program by program_id: administrator, state and scope, assistance type, published maximum assistance, income and home price limits, first-time buyer rule, minimum credit score, property types, loan types, stacking notes, conflicts, status, source URL, and last verified date. Fields the administrator did not publish are null, never estimated.",
    inputSchema: {
      type: "object",
      properties: {
        program_id: { type: "string", description: "Program id from search_programs or match_dpa, for example ca-calhfa-myhome." },
      },
      required: ["program_id"],
      additionalProperties: false,
    },
    outputSchema: envelopeSchema({
      notice: { type: "string" }, verdict: { type: "string" }, program: { type: "object" },
    }, ["notice", "verdict"]),
    annotations: READ_ONLY,
    async run(args, data) {
      const p = data.programs.find((x) => x.id === args.program_id);
      if (!p) return toolError("unknown program_id: " + args.program_id + ". Use search_programs to find valid program ids.");
      return dataResult({
        notice: data.notice,
        verdict: p.name + " administered by " + p.administrator + " (" + p.state + ", " + p.scope + "), status: " + p.status + ".",
        program: p,
      }, data);
    },
  },

  stacking_check: {
    title: "Check whether programs can be combined",
    example: 'stacking_check with {"program_ids":["co-chfa-grant","co-chfa-second-mortgage"]}',
    description: "Can these assistance programs be combined on one purchase? Checks two or more programs against only what their administrators published in the stacking notes and conflict fields, and returns a verdict: COMPATIBLE only when a published note explicitly allows the combination, CONFLICT when a published note or conflict field forbids it, UNKNOWN when the published notes do not say. This tool never guesses a stacking answer.",
    inputSchema: {
      type: "object",
      properties: {
        program_ids: { type: "array", items: { type: "string" }, minItems: 2, description: "Two or more program ids to check together." },
      },
      required: ["program_ids"],
      additionalProperties: false,
    },
    outputSchema: envelopeSchema({
      notice: { type: "string" }, verdict: { type: "string" }, pairs: { type: "array" },
    }, ["notice", "verdict"]),
    annotations: READ_ONLY,
    async run(args, data) {
      const ids = args.program_ids || [];
      if (ids.length < 2) return toolError("program_ids must list at least two program ids.");
      const progs = [];
      for (const id of ids) {
        const p = data.programs.find((x) => x.id === id);
        if (!p) return toolError("unknown program_id: " + id + ". Use search_programs to find valid program ids.");
        progs.push(p);
      }
      const pairs = [];
      for (let i = 0; i < progs.length; i++) {
        for (let j = i + 1; j < progs.length; j++) {
          const a = progs[i], b = progs[j];
          let verdict = "UNKNOWN";
          let why = "Neither program published stacking notes name the other program, so compatibility cannot be determined from published rules. Ask the program administrators.";
          if (a.conflicts_with.includes(b.id) || b.conflicts_with.includes(a.id)) {
            verdict = "CONFLICT";
            why = "A published program note forbids this combination. " + ((a.conflicts_with.includes(b.id) ? a : b).stacking_notes || "");
          } else if (a.compatible_with.includes(b.id) || b.compatible_with.includes(a.id)) {
            verdict = "COMPATIBLE";
            why = "A published program note explicitly allows this combination. " + ((a.compatible_with.includes(b.id) ? a : b).stacking_notes || "");
          }
          pairs.push({ programs: [a.id, b.id], verdict, why });
        }
      }
      const overall = pairs.some((x) => x.verdict === "CONFLICT") ? "CONFLICT"
        : pairs.every((x) => x.verdict === "COMPATIBLE") ? "COMPATIBLE" : "UNKNOWN";
      return dataResult({
        notice: data.notice,
        verdict: overall + ": stacking verdict for " + ids.join(" + ") + " based only on published program notes.",
        pairs,
        programs: progs.map((p) => ({ program_id: p.id, name: p.name, stacking_notes: p.stacking_notes })),
      }, data);
    },
  },

  dpa_stats: {
    title: "Dataset statistics and freshness",
    example: 'dpa_stats with {}',
    description: "How complete and how fresh is the assistance dataset? Returns the total program count, counts by state and by assistance type, how many programs are offered versus closed or paused, the list of closed or paused programs, and the last verified date. Call it to judge coverage before relying on a match result for a given state.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: envelopeSchema({
      notice: { type: "string" }, verdict: { type: "string" },
      total_programs: { type: "integer" }, by_state: { type: "object" }, by_type: { type: "object" },
    }, ["notice", "verdict", "total_programs"]),
    annotations: READ_ONLY,
    async run(args, data) {
      const byState = {}, byType = {};
      for (const p of data.programs) {
        byState[p.state] = (byState[p.state] || 0) + 1;
        byType[p.assistance_type] = (byType[p.assistance_type] || 0) + 1;
      }
      const notOffered = data.programs.filter((p) => !isOffered(p)).map((p) => ({ program_id: p.id, name: p.name, status: p.status }));
      return dataResult({
        notice: data.notice,
        verdict: data.programs.length + " programs across " + Object.keys(byState).filter((s) => s !== "US").length + " states and DC, plus nationwide programs. " + notOffered.length + " program(s) are closed or paused and are excluded from matching.",
        total_programs: data.programs.length,
        states_covered: Object.keys(byState).filter((s) => s !== "US").length,
        by_state: byState, by_type: byType,
        not_offered: notOffered,
        last_verified: "2026-12-28",
      }, data);
    },
  },
};

// TOOLS-END
// === TOOLS (per-server) ==============================================
// Each tool: { example, title, description (say exactly when to call
// it and what it returns), inputSchema, outputSchema, annotations,
// async run(args, data, callCtx) }.
// === END TOOLS =======================================================

// Surface profile resolution (chassis v1.2.6). Returns "lite"
// only when this server stamps a lite set AND the request asks
// for it; anything else is the full surface (null).
function requestProfile(ctx) {
  if (!Array.isArray(LITE_TOOLS) || !LITE_TOOLS.length) return null;
  const req = ctx && ctx.request;
  if (!req) return null;
  try {
    if (new URL(req.url).searchParams.get("profile") === "lite") return "lite";
  } catch { /* fall through to the header check */ }
  const h = req.headers && req.headers.get("X-MCP-Profile");
  if (h && h.trim().toLowerCase() === "lite") return "lite";
  return null;
}

function liteAllows(ctx, name) {
  if (requestProfile(ctx) !== "lite") return true;
  return LITE_TOOLS.includes(name);
}

function toolList(profile) {
  return Object.entries(TOOLS)
    .filter(([name]) => profile !== "lite" || !Array.isArray(LITE_TOOLS) || LITE_TOOLS.includes(name))
    .map(([name, t]) => {
    const entry = {
      name,
      title: t.title || name,
      description: t.example ? `${t.description} Example: ${t.example}.` : t.description,
      inputSchema: t.inputSchema,
    };
    if (t.outputSchema) entry.outputSchema = t.outputSchema;
    if (t.annotations) entry.annotations = { ...t.annotations, title: t.title || name };
    return entry;
  });
}

// ---------------------------------------------------------------------------
// Funnel responses (chassis v1.2.5, CTR program W4; spec:
// mcp-fleet/agent-ctr-2026-12-30/FUNNEL.md). Everything in this
// section is inert unless the server's config stamps a FUNNEL
// block. The taste itself is per-server: the tools module may
// define funnelTaste(data, toolName) returning the bounded taste
// object (counts / verdict class / standing summary only, computed
// from the same live data the caller asked about). One taste per
// caller per day; tasteServed is per-isolate in-memory, like the
// cap buckets it rides beside.
// ---------------------------------------------------------------------------

const tasteServed = new Map();

function tasteAlreadyServed(bucketId) {
  const day = todayPT();
  const id = day + "|" + bucketId;
  if (tasteServed.has(id)) return true;
  if (tasteServed.size > 5000) {
    for (const k of tasteServed.keys()) {
      if (!k.startsWith(day + "|")) tasteServed.delete(k);
    }
  }
  tasteServed.set(id, true);
  return false;
}

function funnelNextStep() {
  return {
    action: "get_free_key",
    url: KEY_SIGNUP_URL,
    key_works_on: "all 13 fleet servers",
    keyed_cap_per_day: KEYED_DAILY_CAP,
    how: "Send the key as 'Authorization: Bearer <key>' on later calls.",
  };
}

function funnelPaidPath() {
  if (!FUNNEL || !FUNNEL.paid_path) return null;
  return {
    exists: true,
    summary: FUNNEL.paid_path.summary,
    url: FUNNEL.paid_path.url,
  };
}

// Shape 1: an anonymous cap hit as a normal tool result (a cap is
// a state, not a failure). Returns null when the data layer cannot
// load, so the dispatch falls back to the legacy cap message: the
// funnel must never turn a cap hit into an outage.
async function funnelCapResult(env, name, bucketId) {
  let data = null;
  try { data = await loadData(env); } catch { data = null; }
  if (!data) return null;
  const payload = {
    status: "cap_reached",
    server: REGISTRY_NAME,
    tool: name,
    limit: {
      scope: "anonymous", cap_per_day: ANON_DAILY_CAP,
      resets: "PT midnight",
    },
    next_step: funnelNextStep(),
  };
  const pp = funnelPaidPath();
  if (pp) payload.paid_path = pp;
  if (tasteAlreadyServed(bucketId)) {
    payload.taste_note =
      "The once-a-day taste was already served to this caller today.";
  } else {
    let taste = null, tasteErr = null;
    try {
      taste = (typeof funnelTaste === "function")
        ? await funnelTaste(data, name) : null;
    } catch (e) { tasteErr = e; }
    if (taste) {
      payload.taste = taste;
    } else {
      payload.taste_note = "No taste is available for this server" +
        (tasteErr
          ? `: ${String(tasteErr.message || tasteErr).slice(0, 80)}`
          : ".");
    }
  }
  const full = envelope(payload, data);
  const text =
    `Daily free limit reached on ${SERVER_INFO.name} ` +
    `(${ANON_DAILY_CAP} anonymous calls/day). A free fleet key ` +
    `raises this to ${KEYED_DAILY_CAP.toLocaleString("en-US")}/day: ` +
    `${KEY_SIGNUP_URL}.`;
  return {
    content: [
      { type: "text", text },
      { type: "text", text: SOURCE_LINE },
    ],
    structuredContent: full,
  };
}

// Shape 2: a keyRequired tool called without a key. Same envelope
// family as Shape 1; the tool states what it would have returned
// (keyRequiredNote, from its description's answer shape) — a batch
// tool cannot honestly taste without running, so no taste is
// computed here. A declared free sibling rides as try_instead.
function funnelKeyRequiredResult(name, tool, data) {
  const payload = {
    status: "key_required",
    server: REGISTRY_NAME,
    tool: name,
    next_step: funnelNextStep(),
  };
  if (tool.keyRequiredNote) payload.would_return = tool.keyRequiredNote;
  const pp = funnelPaidPath();
  if (pp) payload.paid_path = pp;
  if (tool.keyRequiredFreeSibling) {
    payload.try_instead = tool.keyRequiredFreeSibling;
  }
  const full = envelope(payload, data);
  const text =
    `${name} requires a free fleet key (no key was sent with this ` +
    `call). Get one at ${KEY_SIGNUP_URL} and resend with the key ` +
    `as an 'Authorization: Bearer <key>' header.`;
  return {
    content: [
      { type: "text", text },
      { type: "text", text: SOURCE_LINE },
    ],
    structuredContent: full,
  };
}

// Shape 3: attach a tool-declared routing answer to an error
// result. The first text block stays the existing error text
// verbatim; the routing object rides as a second text block (the
// {error, try_instead} shape) and in _meta.try_instead. Error
// results still carry no structuredContent (header rule).
function funnelTryInstead(result, tool, args) {
  if (!FUNNEL || !result || !result.isError) return;
  if (!tool || typeof tool.routeError !== "function") return;
  const first = (result.content && result.content[0] &&
    result.content[0].text) || "";
  let ti = null;
  try { ti = tool.routeError(args || {}, first); } catch { ti = null; }
  if (!ti || !ti.tool) return;
  const block = JSON.stringify({ error: first, try_instead: ti });
  result.content = [...(result.content || []),
    { type: "text", text: block }];
  result._meta = { ...(result._meta || {}), try_instead: ti };
}

// Shape 4: the success footer. The state an agent needs to plan
// its next call (keyed? how much room in this scope?), plus the
// adjacency pointer line as sibling_hint when the pointer engine
// already fired one for this result. Hero tools only (config
// "hero_tools"); never a fleet directory dump.
function funnelFooter(result, name, keyed, ptr) {
  if (!FUNNEL || !result || result.isError) return;
  if (!Array.isArray(FUNNEL.hero_tools) ||
      !FUNNEL.hero_tools.includes(name)) return;
  const fleet = {
    keyed: !!keyed,
    calls_today_scope: keyed
      ? `keyed ${KEYED_DAILY_CAP}/day`
      : `anonymous ${ANON_DAILY_CAP}/day`,
  };
  if (ptr && ptr.line) fleet.sibling_hint = ptr.line;
  result._meta = { ...(result._meta || {}), fleet };
}

// ---------------------------------------------------------------------------
// JSON-RPC handling
// ---------------------------------------------------------------------------

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

// ---------------------------------------------------------------------------
// Key funnel (milk-program Lane 2 pattern)
// ---------------------------------------------------------------------------


// Fleet fetch: prefer a Cloudflare service binding (env.<NAME>, no
// public HTTP hop) and fall back to a plain fetch. A Worker fetching
// a *.workers.dev URL gets Cloudflare error 1042, which silently
// degraded the key funnel to anonymous and broke sibling joins
// until 2026-12-28; service bindings are the fix (see
// ~/workspace/mcp-fleet/chassis-1042-fix-2026-12-28/FIX.md).
async function fleetFetch(env, bindingName, url, init) {
  const svc = env && env[bindingName];
  if (svc && typeof svc.fetch === "function") return svc.fetch(url, init);
  return fetch(url, init);
}

async function resolveKey(request, ctx) {
  if (!request) return null;
  const authz = request.headers.get("Authorization") || "";
  const m = authz.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const key = m[1].trim();
  if (!key.startsWith(KEY_PREFIX)) return "invalid";
  if (ctx && ctx.authCache && ctx.authCache.has(key)) return ctx.authCache.get(key);
  let out = null;
  try {
    const res = await fleetFetch(ctx && ctx.env, "API_TIERS", KEY_VERIFY_URL, {
      headers: {
        Authorization: `Bearer ${key}`,
        "User-Agent": `${SERVER_INFO.name}-mcp/1.0 (${MCP_ENDPOINT})`,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 200) {
      const body = await res.json().catch(() => null);
      if (body && typeof body.tier === "string") out = { tier: body.tier };
    } else if (res.status === 401 || res.status === 403) {
      out = "invalid";
    } else {
      out = "unreachable";
    }
  } catch {
    out = "unreachable"; // store unreachable: anonymous depth, never an outage
  }
  if (ctx && ctx.authCache) ctx.authCache.set(key, out);
  return out;
}

const ANON_DAILY_CAP = 25;
const KEYED_DAILY_CAP = 1000;
const capBuckets = new Map();

function capExceeded(bucketId, limit) {
  const day = todayPT();
  const id = day + "|" + bucketId;
  let b = capBuckets.get(id);
  if (!b) {
    if (capBuckets.size > 5000) {
      for (const k of capBuckets.keys()) {
        if (!k.startsWith(day + "|")) capBuckets.delete(k);
      }
    }
    b = { count: 0 };
    capBuckets.set(id, b);
  }
  b.count += 1;
  return b.count > limit;
}

function extractBearerKey(request) {
  if (!request) return null;
  const authz = request.headers.get("Authorization") || "";
  const m = authz.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

async function hashKey(key) {
  const buf = await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

const ANON_CAP_MESSAGE =
  `Daily limit reached for anonymous MCP calls (${ANON_DAILY_CAP} per day). ` +
  "A free API key raises the limit to 1,000 calls per day and works across " +
  `the whole fleet: sign up with your email at ${KEY_SIGNUP_URL} and send ` +
  "the key as an Authorization: Bearer header with your MCP requests. " +
  SOURCE_LINE;

const KEYED_CAP_MESSAGE =
  `Daily limit reached for keyed MCP calls (${KEYED_DAILY_CAP} per day). ` +
  "Your API key has used its 1,000 MCP calls for today. " + SOURCE_LINE;

// Best-effort ToolStats fire-and-forget; a counting failure never
// affects the call.
function statsFire(env, ctx, path) {
  if (!env || !env.TOOL_STATS) return;
  try {
    const stub = env.TOOL_STATS.get(env.TOOL_STATS.idFromName("global"));
    const p = stub.fetch("https://tool-stats" + path).catch(() => {});
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(p);
  } catch { /* counting is best-effort */ }
}

const METHOD_BUCKETS = [
  "initialize", "tools/list", "tools/call", "ping",
  "resources/list", "resources/read", "prompts/list", "prompts/get",
  "notifications/initialized", "skills/list", "skills/get", "other",
];

// ---------------------------------------------------------------------------
// Agent measurement (chassis v1.2.3, CTR program W1; spec in
// mcp-fleet/agent-ctr-2026-12-30/MEASUREMENT.md). Three event types
// are recorded in the ToolStats DO: initialize (with a fingerprint),
// tools/list, tools/call (with outcome). The fingerprint is a
// SHA-256 over clientInfo name + version + protocolVersion +
// (verified key id | caller IP /24): it identifies an agent
// software setup, never a person, and no raw IP is ever stored (the
// /24 enters only as hash input). Sessions join on the
// Mcp-Session-Id header when the client sends one, else on a hash
// of IP /24 + presented-key hash + user-agent; the join is an
// approximation for stateless clients and the stats read says so
// via field naming, not fine print. Recording is awaited (so a
// session's events land in order) but fail-silent: a measurement
// failure never changes a response.
// ---------------------------------------------------------------------------

const AGENT_CRAWLER_PATTERNS = [
  "fleet-health", "ctr-program-probe", "glama", "registry", "validator",
];

function agentIsCrawler(clientName, ua) {
  const n = String(clientName || "").toLowerCase();
  const u = String(ua || "").toLowerCase();
  return AGENT_CRAWLER_PATTERNS.some((p) => n.includes(p) || u.includes(p));
}

function ipPrefix(ip) {
  const s = String(ip || "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) {
    return s.split(".").slice(0, 3).join(".") + ".0/24";
  }
  if (s.includes(":")) return s.split(":").slice(0, 3).join(":") + "::/48";
  return "unknown";
}

// Hash of the fleet key as presented (no store verification): used
// only to keep a session's join key stable across its requests.
async function presentedKeyHash(request) {
  const raw = extractBearerKey(request);
  if (!raw || !raw.startsWith(KEY_PREFIX)) return null;
  return hashKey(raw);
}

async function agentJoinKey(request, keyHash) {
  if (!request) return "f:unknown";
  const sid = request.headers.get("Mcp-Session-Id");
  if (sid) return "s:" + (await fleetSha256Hex(sid)).slice(0, 32);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const ua = request.headers.get("User-Agent") || "";
  const input = ipPrefix(ip) + "|" + (keyHash || "anon") + "|" + ua.slice(0, 120);
  return "f:" + (await fleetSha256Hex(input)).slice(0, 32);
}

async function agentEvent(env, payload) {
  if (!env || !env.TOOL_STATS) return;
  try {
    const stub = env.TOOL_STATS.get(env.TOOL_STATS.idFromName("global"));
    await stub.fetch("https://tool-stats/agent-event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch { /* measurement is best-effort; never affects the call */ }
}

async function agentObserveInitialize(env, ctx, params) {
  try {
    const request = ctx && ctx.request;
    if (!request) return;
    const ci = (params && params.clientInfo) || {};
    const name = typeof ci.name === "string" ? ci.name.slice(0, 80) : "";
    const version = typeof ci.version === "string" ? ci.version.slice(0, 40) : "";
    const proto = params && typeof params.protocolVersion === "string"
      ? params.protocolVersion : "";
    const auth = await resolveKey(request, ctx);
    const keyed = !!(auth && typeof auth === "object");
    const pkh = await presentedKeyHash(request);
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const identity = keyed && pkh ? "key:" + pkh : "ip:" + ipPrefix(ip);
    const fp = (await fleetSha256Hex(
      [name, version, proto, identity].join("\n"))).slice(0, 32);
    await agentEvent(env, {
      type: "init", fp, family: name || "unknown", keyed,
      crawler: agentIsCrawler(name, request.headers.get("User-Agent")),
      join: await agentJoinKey(request, pkh),
    });
  } catch { /* best-effort */ }
}

async function agentObserveList(env, ctx) {
  try {
    const request = ctx && ctx.request;
    if (!request) return;
    await agentEvent(env, {
      type: "list",
      join: await agentJoinKey(request, await presentedKeyHash(request)),
    });
  } catch { /* best-effort */ }
}

async function agentObserveCall(env, ctx, ok) {
  try {
    const request = ctx && ctx.request;
    if (!request) return;
    await agentEvent(env, {
      type: "call", ok: !!ok,
      join: await agentJoinKey(request, await presentedKeyHash(request)),
    });
  } catch { /* best-effort */ }
}


// ---------------------------------------------------------------------------
// Skills manifest helper. Through chassis v1.2.1 this backed the
// SEP-2640 skills/list + skills/get MCP methods and the skill://
// resources; v1.2.2 removed those MCP methods (method-not-found now)
// after the Claude Connectors Directory rejection, so skillManifest
// is retained only for a possible future re-advertisement (see the
// v1.2.2 note at CHASSIS_VERSION for the two fixes that must land
// first). The live skills surface is the HTTP well-known index
// below (skillsWellKnownIndex), which is unchanged.
// ---------------------------------------------------------------------------

async function fleetSha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function skillManifest() {
  const out = [];
  for (const sk of SKILLS) {
    out.push({
      name: sk.name,
      description: sk.description,
      files: [{
        path: "SKILL.md",
        digest: await fleetSha256Hex(sk.content),
        size: new TextEncoder().encode(sk.content).length,
      }],
    });
  }
  return out;
}

// Agent Skills discovery index (agentskills.io discovery v0.2.0, the
// document skills.sh and the npx skills installer crawl). Entries are
// generated from the same SKILLS stamped into this server, so
// the index can never drift from the served skills; the digest is the
// SHA-256 of the exact SKILL.md bytes served at the entry's url.
async function skillsWellKnownIndex(origin) {
  const out = [];
  for (const sk of SKILLS) {
    out.push({
      name: sk.name,
      description: sk.description,
      type: "skill-md",
      url: `${origin}/.well-known/skills/${sk.name}/SKILL.md`,
      digest: "sha256:" + (await fleetSha256Hex(sk.content)),
    });
  }
  return {
    $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
    skills: out,
  };
}

export async function handleRpc(msg, env, ctx) {
  const { id, method, params } = msg || {};
  const isNotification = id === undefined || id === null;

  if (method !== "tools/call") {
    const bucket = METHOD_BUCKETS.includes(method) ? method : "other";
    let path = "/count-method?method=" + encodeURIComponent(bucket);
    if (method === "initialize" && params && params.clientInfo &&
        typeof params.clientInfo.name === "string" && params.clientInfo.name) {
      path += "&client=" + encodeURIComponent(params.clientInfo.name.slice(0, 80));
    }
    statsFire(env, ctx, path);
  }

  switch (method) {
    case "initialize": {
      await agentObserveInitialize(env, ctx, params);
      // Honest versioning: negotiate to the client's version when
      // supported, else our latest supported. Never echo a version
      // this server does not implement.
      const requested = params && params.protocolVersion;
      const negotiated = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : PROTOCOL_VERSION;
      return rpcResult(id, {
        protocolVersion: negotiated,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
        data: await dataBlockSafe(env),
      });
    }
    case "ping":
      return isNotification ? null : rpcResult(id, {});
    case "tools/list":
      await agentObserveList(env, ctx);
      return rpcResult(id, { tools: toolList(requestProfile(ctx)) });
    // v1.2.2: skills/list, skills/get, resources/list,
    // resources/templates/list, resources/read and prompts/* are
    // intentionally NOT handled here. They fall through to the
    // default method-not-found (-32601), the proven-approved shape
    // (see the v1.2.2 note at CHASSIS_VERSION). Skills remain
    // available over HTTP at /.well-known/skills/ only.
    case "tools/call": {
      const name = params && params.name;
      const tool = TOOLS[name];
      if (!tool) {
        statsFire(env, ctx, "/count-method?method=" + encodeURIComponent("tools/call"));
        await agentObserveCall(env, ctx, false);
        return rpcError(id, -32602, `unknown tool: ${name}`);
      }
      if (!liteAllows(ctx, name)) {
        statsFire(env, ctx, "/count-method?method=" + encodeURIComponent("tools/call"));
        await agentObserveCall(env, ctx, false);
        return rpcError(id, -32602, `tool ${name} is not served on the lite profile of this server; connect to the same endpoint without ?profile=lite for the full tool surface`);
      }
      // Funnel: resolve the caller's key (memoized per request). A
      // verified key of ANY tier makes the caller keyed. Invalid or
      // unreachable store = anonymous (fail soft, never an outage).
      const request = ctx && ctx.request;
      const auth = await resolveKey(request, ctx);
      const keyed = !!(auth && typeof auth === "object");
      const rawKey = keyed ? extractBearerKey(request) : null;
      statsFire(env, ctx, "/count?tool=" + encodeURIComponent(name));
      statsFire(env, ctx, "/count-method?method=" + encodeURIComponent("tools/call"));
      statsFire(env, ctx, "/count-auth?kind=" + (keyed ? "keyed" : "anonymous"));
      const ip = (request && request.headers.get("CF-Connecting-IP")) || "unknown";
      const keyHash = keyed && rawKey ? await hashKey(rawKey) : null;
      let capped = false;
      if (keyed && keyHash) {
        capped = capExceeded("key:" + keyHash, KEYED_DAILY_CAP);
      } else {
        capped = capExceeded("ip:" + ip, ANON_DAILY_CAP);
      }
      if (capped) {
        statsFire(env, ctx, "/count-cap");
        // Funnel Shape 1 (v1.2.5, config-gated, anonymous only):
        // the structured cap envelope replaces the plain error
        // text. Any failure inside the funnel falls back to the
        // legacy message below, byte for byte.
        let cappedResult = null;
        if (FUNNEL && !keyed) {
          try {
            cappedResult = await funnelCapResult(env, name, "ip:" + ip);
          } catch { cappedResult = null; }
        }
        if (!cappedResult) {
          let msg = (keyed ? KEYED_CAP_MESSAGE : ANON_CAP_MESSAGE) +
            " " + FLEET_KEY_SENTENCE;
          const cp = capPointer(name);
          if (cp) {
            msg += " " + cp.line;
            statsFire(env, ctx, "/count-pointer?tool=" +
              encodeURIComponent(name) + "&sibling=" +
              encodeURIComponent(cp.entry.sibling_slug));
          }
          cappedResult = toolError(msg);
        }
        await maybeReceipt(env, {
          name, args: params.arguments || {}, result: cappedResult,
          state: "denied", policy: "cap_hit", keyed, auth, keyHash,
        });
        await agentObserveCall(env, ctx, false);
        return rpcResult(id, cappedResult);
      }
      if (keyHash) {
        statsFire(env, ctx, "/count-key?hash=" + encodeURIComponent(keyHash));
      }
      const callCtx = {
        env: env || {},
        auth: keyed ? auth : null,
        authStatus: keyed ? "keyed:" + auth.tier
          : auth === "invalid" ? "invalid_key_ignored"
          : auth === "unreachable" ? "key_store_unreachable_anonymous"
          : "anonymous",
      };
      try {
        const data = await loadData(env);
        // Funnel Shape 2 (v1.2.5, config-gated): a keyRequired tool
        // called without a key gets the key_required envelope
        // instead of running. The tool does not run, so nothing it
        // would have charged for is computed or leaked.
        if (FUNNEL && tool.keyRequired && !keyed) {
          const krResult = funnelKeyRequiredResult(name, tool, data);
          await maybeReceipt(env, {
            name, args: params.arguments || {}, result: krResult,
            state: "denied", policy: "key_required", keyed, auth, keyHash,
          });
          await agentObserveCall(env, ctx, false);
          return rpcResult(id, krResult);
        }
        const result = await tool.run(params.arguments || {}, data, callCtx);
        // Funnel Shape 3: routing answer on error results.
        funnelTryInstead(result, tool, params.arguments || {});
        const ptr = adjacencyPointer(name, result, callCtx);
        if (ptr && Array.isArray(result.content)) {
          result.content = [...result.content,
            { type: "text", text: ptr.line }];
          statsFire(env, ctx, "/count-pointer?tool=" +
            encodeURIComponent(name) + "&sibling=" +
            encodeURIComponent(ptr.entry.sibling_slug));
        }
        // Funnel Shape 4: the _meta.fleet state footer on
        // successful hero-tool results.
        funnelFooter(result, name, keyed, ptr);
        await maybeReceipt(env, {
          name, args: params.arguments || {}, result,
          state: result.isError ? "error" : "ok", policy: "allowed",
          keyed, auth, keyHash,
        });
        await agentObserveCall(env, ctx, !result.isError);
        return rpcResult(id, result);
      } catch (e) {
        const errResult = toolError(`tool failed: ${e.message}`);
        funnelTryInstead(errResult, tool, params.arguments || {});
        await maybeReceipt(env, {
          name, args: params.arguments || {}, result: errResult,
          state: "error", policy: "allowed", keyed, auth, keyHash,
        });
        await agentObserveCall(env, ctx, false);
        return rpcResult(id, errResult);
      }
    }
    default:
      if (isNotification) return null;
      return rpcError(id, -32601, `method not found: ${method}`);
  }
}

// ---------------------------------------------------------------------------
// Best-effort free-tier rate limit: per-IP fixed window, per isolate.
// ---------------------------------------------------------------------------

const RATE_LIMIT = 600; // requests per window per IP
const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const b = rateBuckets.get(ip);
  if (!b || now - b.start > RATE_WINDOW_MS) {
    rateBuckets.set(ip, { start: now, count: 1 });
    return false;
  }
  b.count += 1;
  return b.count > RATE_LIMIT;
}

// ---------------------------------------------------------------------------
// ToolStats Durable Object: per-tool counts plus per-day maps for
// methods, initialize clientInfo names, the keyed/anonymous split and
// cap hits (35-day rolling window). Plain class (no cloudflare:workers
// import) so this file stays dependency-free and node-importable.
// Read surface: GET /admin/tool-stats (X-Admin-Secret).
// ---------------------------------------------------------------------------

function dayDiff(a, b) {
  // Whole days between two YYYY-MM-DD dates (PT day strings).
  const ms = Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z");
  return Math.round(ms / 86400000);
}

function pruneDays(map) {
  const keys = Object.keys(map).sort();
  while (keys.length > 35) delete map[keys.shift()];
  return map;
}

// Agent-measurement day record (v1.2.3). fpSet holds the day's
// distinct agent fingerprints (capped at 500; beyond the cap the
// day reports fingerprint_cap: true and unique counts stop growing
// while event counts keep counting). families[fam] tracks
// initialize events, unique fingerprints, tools/list events and
// tools/call events attributed through the session join.
function emptyAgentDay() {
  return {
    init: 0, list: 0, firstCall: 0, repeatCall: 0, payoff: 0,
    keyedSessions: 0, crawlerInit: 0, fpSet: [], fpOverflow: false,
    families: {},
  };
}

function agentDayView(d, authBucket) {
  const fams = {};
  for (const [fam, fe] of Object.entries(d.families || {})) {
    fams[fam] = {
      initialize_events: fe.init || 0,
      unique_fingerprints: fe.uniq || 0,
      tools_list_events: fe.list || 0,
      tools_call_events: fe.calls || 0,
    };
  }
  const keyed = (authBucket && authBucket.tools_call_keyed) || 0;
  const anon = (authBucket && authBucket.tools_call_anonymous) || 0;
  return {
    initialize_events: d.init || 0,
    unique_fingerprints: (d.fpSet || []).length,
    fingerprint_cap: d.fpOverflow ? "500+" : null,
    tools_list_events: d.list || 0,
    first_call_sessions: d.firstCall || 0,
    repeat_call_sessions: d.repeatCall || 0,
    payoff_sessions: d.payoff || 0,
    keyed_sessions: d.keyedSessions || 0,
    keyed_share_calls: keyed + anon > 0
      ? Math.round((keyed / (keyed + anon)) * 1000) / 1000 : null,
    crawler_initialize_events: d.crawlerInit || 0,
    by_client_family: fams,
  };
}

export class ToolStats {
  constructor(state, env) {
    this.storage = state.storage;
  }

  async bumpDayMap(key, field) {
    const map = (await this.storage.get(key)) || {};
    const day = todayPT();
    const bucket = map[day] || {};
    bucket[field] = (bucket[field] || 0) + 1;
    map[day] = bucket;
    pruneDays(map);
    await this.storage.put(key, map);
    return bucket[field];
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/count") {
      const tool = String(url.searchParams.get("tool") || "unknown").slice(0, 80);
      const counts = (await this.storage.get("counts")) || {};
      counts[tool] = (counts[tool] || 0) + 1;
      const days = (await this.storage.get("days")) || {};
      const day = todayPT();
      const bucket = days[day] || {};
      bucket[tool] = (bucket[tool] || 0) + 1;
      days[day] = bucket;
      pruneDays(days);
      await this.storage.put("counts", counts);
      await this.storage.put("days", days);
      return Response.json({ ok: true, tool, total: counts[tool] });
    }
    if (url.pathname === "/count-method") {
      const raw = String(url.searchParams.get("method") || "other");
      const method = METHOD_BUCKETS.includes(raw) ? raw : "other";
      const total = await this.bumpDayMap("methodDays", method);
      const client = String(url.searchParams.get("client") || "").slice(0, 80);
      if (client) await this.bumpDayMap("clientDays", client);
      return Response.json({ ok: true, method, total });
    }
    if (url.pathname === "/count-auth") {
      const kind = url.searchParams.get("kind") === "keyed"
        ? "tools_call_keyed" : "tools_call_anonymous";
      const total = await this.bumpDayMap("authDays", kind);
      return Response.json({ ok: true, kind, total });
    }
    if (url.pathname === "/count-cap") {
      const total = await this.bumpDayMap("authDays", "cap_hits");
      return Response.json({ ok: true, kind: "cap_hits", total });
    }
    if (url.pathname === "/count-pointer") {
      // Pointer measurement (v1.1.0): one counter per tool>sibling
      // pair per day. The fleet rollup joins this with first-seen
      // key data on the sibling to compute pointer-to-first-call
      // rates; a pair under 0.5% after 60 days loses its map row.
      const tool = String(url.searchParams.get("tool") || "unknown").slice(0, 80);
      const sibling = String(url.searchParams.get("sibling") || "unknown").slice(0, 80);
      const total = await this.bumpDayMap("pointerDays", tool + ">" + sibling);
      return Response.json({ ok: true, kind: "pointer", total });
    }
    if (url.pathname === "/count-key") {
      // Per-key-hash usage (v1.1.0) for the cross-server key rollup:
      // hash prefix only (32 hex chars of SHA-256, as in the cap
      // buckets), never a raw key. Records first/last day + calls
      // on THIS server; the rollup joins across servers by hash.
      const hash = String(url.searchParams.get("hash") || "").slice(0, 32);
      if (!/^[0-9a-f]{16,32}$/.test(hash)) {
        return Response.json({ ok: false, kind: "key_use" }, { status: 400 });
      }
      const keyUse = (await this.storage.get("keyUse")) || {};
      const day = todayPT();
      const rec = keyUse[hash] || { first: day, last: day, calls: 0 };
      rec.last = day;
      rec.calls += 1;
      keyUse[hash] = rec;
      // Bound storage: drop keys idle over 35 days, then oldest-seen
      // beyond 5,000 keys.
      for (const h of Object.keys(keyUse)) {
        if (dayDiff(keyUse[h].last, day) > 35) delete keyUse[h];
      }
      const hashes = Object.keys(keyUse);
      if (hashes.length > 5000) {
        hashes.sort((a, b) => (keyUse[a].last < keyUse[b].last ? -1 : 1));
        for (const h of hashes.slice(0, hashes.length - 5000)) delete keyUse[h];
      }
      await this.storage.put("keyUse", keyUse);
      return Response.json({ ok: true, kind: "key_use", calls: rec.calls });
    }
    if (url.pathname === "/receipt-reserve") {
      // Assigns prev_hash from the chain head, computes receipt_hash
      // over the canonical body (all fields except receipt_hash and
      // sig), stores the receipt unsigned; the worker signs and
      // attaches via /receipt-attach. Serialized here so concurrent
      // isolates cannot fork the chain.
      let f;
      try { f = await request.json(); } catch { return Response.json({ ok: false }, { status: 400 }); }
      if (!f || !f.receipt_id) return Response.json({ ok: false }, { status: 400 });
      const genesis = await receiptGenesis();
      const head = (await this.storage.get("receiptHead")) || genesis;
      const withPrev = { ...f, prev_hash: head };
      const hashBody = { ...withPrev };
      delete hashBody.receipt_hash;
      delete hashBody.sig;
      const hash = await fleetSha256Hex(canonicalJson(hashBody));
      const stored = { ...withPrev, receipt_hash: hash, sig: null };
      const order = (await this.storage.get("receiptOrder")) || [];
      await this.storage.put("receipt:" + f.receipt_id, stored);
      await this.storage.put("receiptByHash:" + hash, f.receipt_id);
      order.push(f.receipt_id);
      while (order.length > 1000) {
        const old = order.shift();
        const oldRec = await this.storage.get("receipt:" + old);
        if (oldRec) await this.storage.delete("receiptByHash:" + oldRec.receipt_hash);
        await this.storage.delete("receipt:" + old);
      }
      await this.storage.put("receiptOrder", order);
      await this.storage.put("receiptHead", hash);
      return Response.json({ ok: true, prev_hash: head, receipt_hash: hash });
    }
    if (url.pathname === "/receipt-attach") {
      let f;
      try { f = await request.json(); } catch { return Response.json({ ok: false }, { status: 400 }); }
      if (!f || !f.receipt_id) return Response.json({ ok: false }, { status: 400 });
      const rec = await this.storage.get("receipt:" + f.receipt_id);
      if (!rec) return Response.json({ ok: false }, { status: 404 });
      rec.sig = String(f.sig || "");
      await this.storage.put("receipt:" + f.receipt_id, rec);
      return Response.json({ ok: true });
    }
    if (url.pathname === "/receipt-get") {
      let rec = null;
      const id = url.searchParams.get("id");
      const hash = url.searchParams.get("hash");
      if (id) rec = (await this.storage.get("receipt:" + id)) || null;
      if (!rec && hash) {
        const rid = await this.storage.get("receiptByHash:" + hash);
        if (rid) rec = (await this.storage.get("receipt:" + rid)) || null;
      }
      if (!rec) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, receipt: rec });
    }
    if (url.pathname === "/receipt-head") {
      const genesis = await receiptGenesis();
      const head = (await this.storage.get("receiptHead")) || genesis;
      const order = (await this.storage.get("receiptOrder")) || [];
      return Response.json({ ok: true, head, genesis, count: order.length });
    }
    if (url.pathname === "/agent-event") {
      // Agent measurement (v1.2.3): initialize / tools/list /
      // tools/call session funnel. Sessions live for 2 hours in
      // `agentSessions` (the join window is 30 minutes; the extra
      // slack absorbs clock skew and slow clients) and are pruned
      // on every event. Crawler sessions are tracked so their
      // list/call events can be excluded, but they bump only
      // crawlerInit. A session record created by a list/call event
      // with no prior initialize is a stub (the client connected
      // before this chassis shipped, or never initialized); stubs
      // still count toward first/repeat/payoff when they qualify.
      let f;
      try { f = await request.json(); } catch { return Response.json({ ok: false }, { status: 400 }); }
      if (!f || !["init", "list", "call"].includes(f.type)) {
        return Response.json({ ok: false }, { status: 400 });
      }
      const day = todayPT();
      const now = Date.now();
      const agentDays = (await this.storage.get("agentDays")) || {};
      const d = agentDays[day] || emptyAgentDay();
      if (!Array.isArray(d.fpSet)) d.fpSet = [];
      if (!d.families || typeof d.families !== "object") d.families = {};
      const sessions = (await this.storage.get("agentSessions")) || {};
      for (const k of Object.keys(sessions)) {
        if (now - (sessions[k].t || 0) > 2 * 3600 * 1000) delete sessions[k];
      }
      const join = String(f.join || "").slice(0, 80);
      const getSess = () => {
        if (!join) return null;
        if (!sessions[join]) {
          sessions[join] = {
            t: now, listed: false, calls: 0, fc: false, rc: false,
            payoff: false, crawler: false, fam: null, stub: true,
          };
        }
        return sessions[join];
      };
      if (f.type === "init") {
        const s = getSess();
        if (s) {
          s.t = now; s.stub = false; s.crawler = !!f.crawler;
          s.fam = String(f.family || "unknown").slice(0, 80) || "unknown";
        }
        if (f.crawler) {
          d.crawlerInit += 1;
        } else {
          d.init += 1;
          const fam = String(f.family || "unknown").slice(0, 80) || "unknown";
          const fe = d.families[fam] ||
            (d.families[fam] = { init: 0, uniq: 0, list: 0, calls: 0 });
          fe.init += 1;
          const fp = String(f.fp || "");
          if (fp && !d.fpSet.includes(fp)) {
            if (d.fpSet.length < 500) { d.fpSet.push(fp); fe.uniq += 1; }
            else d.fpOverflow = true;
          }
          if (f.keyed) d.keyedSessions += 1;
        }
      } else if (f.type === "list") {
        const s = getSess();
        if (s) {
          s.t = now; s.listed = true;
          if (!s.crawler) {
            d.list += 1;
            if (s.fam) {
              const fe = d.families[s.fam] ||
                (d.families[s.fam] = { init: 0, uniq: 0, list: 0, calls: 0 });
              fe.list += 1;
            }
          }
        }
      } else if (f.type === "call") {
        const s = getSess();
        if (s) {
          s.t = now;
          if (!s.crawler) {
            if (s.fam) {
              const fe = d.families[s.fam] ||
                (d.families[s.fam] = { init: 0, uniq: 0, list: 0, calls: 0 });
              fe.calls += 1;
            }
            if (s.calls === 0) {
              if (s.listed && !s.fc) { d.firstCall += 1; s.fc = true; }
              if (f.ok && !s.payoff) { d.payoff += 1; s.payoff = true; }
            } else if (s.calls === 1) {
              if (!s.rc) { d.repeatCall += 1; s.rc = true; }
              if (!s.payoff) { d.payoff += 1; s.payoff = true; }
            }
            s.calls += 1;
          }
        }
      }
      agentDays[day] = d;
      pruneDays(agentDays);
      await this.storage.put("agentDays", agentDays);
      await this.storage.put("agentSessions", sessions);
      return Response.json({ ok: true, type: f.type });
    }
    if (url.pathname === "/read") {
      const counts = (await this.storage.get("counts")) || {};
      const days = (await this.storage.get("days")) || {};
      const methodDays = (await this.storage.get("methodDays")) || {};
      const clientDays = (await this.storage.get("clientDays")) || {};
      const authDays = (await this.storage.get("authDays")) || {};
      const pointerDays = (await this.storage.get("pointerDays")) || {};
      const keyUse = (await this.storage.get("keyUse")) || {};
      const agentDaysRaw = (await this.storage.get("agentDays")) || {};
      const today = todayPT();
      const agents = agentDayView(agentDaysRaw[today] || emptyAgentDay(),
        authDays[today] || {});
      const agentsDays = {};
      for (const [day, rec] of Object.entries(agentDaysRaw)) {
        agentsDays[day] = agentDayView(rec, authDays[day] || {});
      }
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      return Response.json({ total, counts, days, methodDays, clientDays, authDays, pointerDays, keyUse, agents, agentsDays, chassis: CHASSIS_VERSION });
    }
    return new Response("not found", { status: 404 });
  }
}

// ---------------------------------------------------------------------------
// Discovery documents (SEP-2127 server card + AI Catalog + llms.txt)
// ---------------------------------------------------------------------------

function serverCard() {
  // SEP-2127 (Final): cards describe remote connectivity only and
  // deliberately exclude primitives — no tools/resources/prompts
  // lists (that was the superseded SEP-1649 draft shape, removed
  // 2026-12-30). Description is the <=100-char registry text.
  return {
    $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    name: REGISTRY_NAME,
    version: SERVER_INFO.version,
    title: SERVER_INFO.title,
    description: CARD_SHORT_DESCRIPTION || CARD_DESCRIPTION,
    websiteUrl: SERVER_INFO.websiteUrl,
    remotes: [
      {
        type: "streamable-http",
        url: MCP_ENDPOINT,
        supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS,
      },
    ],
  };
}

function aiCatalog() {
  return {
    specVersion: "1.0",
    entries: [
      {
        identifier: `urn:air:dpa-mcp.jzeichner.workers.dev:mcp:${SERVER_INFO.name}`,
        displayName: SERVER_INFO.title,
        type: "application/mcp-server-card+json",
        url: `https://${"dpa-mcp.jzeichner.workers.dev"}/server-card`,
      },
    ],
  };
}

function glamaJson() {
  return {
    $schema: "https://glama.ai/mcp/schemas/server.json",
    maintainers: ["ultimatejordan"],
  };
}

function llmsTxt() {
  const lines = [
    `# ${SERVER_INFO.title}`,
    "",
    CARD_DESCRIPTION,
    "",
    `MCP endpoint (Streamable HTTP, JSON-RPC 2.0): ${MCP_ENDPOINT}`,
    `Human page: ${HUMAN_URL}`,
    `Trust page: https://dpa-mcp.jzeichner.workers.dev/trust`,
    "",
    "## Tools",
    "",
  ];
  for (const [name, t] of Object.entries(TOOLS)) {
    lines.push(`- ${name}: ${t.title || name}. ${t.description}`);
  }
  lines.push(
    "",
    "## Access",
    "",
    `Anonymous callers get ${ANON_DAILY_CAP} tool calls per day. A free API ` +
    `key raises the limit to ${KEYED_DAILY_CAP} per day. ${FLEET_KEY_SENTENCE} ` +
    `Sign up at ${KEY_SIGNUP_URL} and send the key as an ` +
    "Authorization: Bearer header.",
    "",
    `Fleet chassis: v${CHASSIS_VERSION}`,
    "",
    SOURCE_LINE,
    "",
  );
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Trust page + audit receipts (chassis v1.2.0). The trust page is
// generated at request time from data the server already holds: its
// config, its live data block, and one live golden-query run shown
// with its source line. No figure on the page is baked.
//
// Receipts implement AUDIT-RECEIPTS-SPEC.md for servers whose config
// sets "receipts": true AND that hold a RECEIPT_SIGNING_KEY secret
// (per-server Ed25519 JWK). One receipt per tools/call outcome
// (ok / error / denied alike), hash-chained through the ToolStats
// Durable Object (the DO assigns prev_hash and receipt_hash, the
// worker signs, the DO stores the signature). A receipting failure
// degrades /health (receipts: "degraded"); it never changes the
// caller's answer. Argument and result CONTENT is never stored:
// hashes only.
// ---------------------------------------------------------------------------

let receiptsDegraded = false;
let receiptKmCache = null;

function escHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function canonicalJson(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(v).sort();
  return "{" + keys.map((k) =>
    JSON.stringify(k) + ":" + canonicalJson(v[k])).join(",") + "}";
}

function uuidv7() {
  const now = Date.now();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[0] = Math.floor(now / 2 ** 40) & 0xff;
  b[1] = Math.floor(now / 2 ** 32) & 0xff;
  b[2] = Math.floor(now / 2 ** 24) & 0xff;
  b[3] = Math.floor(now / 2 ** 16) & 0xff;
  b[4] = Math.floor(now / 2 ** 8) & 0xff;
  b[5] = now & 0xff;
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function b64urlEncode(buf) {
  let s = "";
  for (const x of new Uint8Array(buf)) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(s) {
  const t = String(s).replace(/-/g, "+").replace(/_/g, "/");
  const pad = t.length % 4 ? "=".repeat(4 - (t.length % 4)) : "";
  const bin = atob(t + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function receiptKeyMaterial(env) {
  const raw = env && env.RECEIPT_SIGNING_KEY;
  if (!raw) return null;
  if (receiptKmCache && receiptKmCache.raw === raw) return receiptKmCache;
  try {
    const jwk = typeof raw === "string" ? JSON.parse(raw) : raw;
    const alg = { name: "Ed25519" };
    const privateKey = await crypto.subtle.importKey(
      "jwk", jwk, alg, true, ["sign"]);
    const publicKey = await crypto.subtle.importKey(
      "jwk", { kty: jwk.kty, crv: jwk.crv, x: jwk.x }, alg, true, ["verify"]);
    const km = {
      raw, privateKey, publicKey,
      kid: jwk.kid || (SERVER_INFO.name + "-1"),
      publicX: jwk.x,
      validFrom: jwk.valid_from || null,
    };
    receiptKmCache = km;
    return km;
  } catch {
    return null;
  }
}

function receiptsLive(env) {
  return !!(RECEIPTS_ENABLED && env && env.RECEIPT_SIGNING_KEY && env.TOOL_STATS);
}

async function receiptGenesis() {
  return fleetSha256Hex("fleet-receipts-genesis:" + REGISTRY_NAME);
}

// Writes one receipt for a finished tools/call. Returns the metadata
// block for the result's _meta, or null when receipts are off or the
// write failed (the failure marks the chain degraded on /health).
async function writeReceipt(env, fields) {
  if (!receiptsLive(env)) return null;
  try {
    const km = await receiptKeyMaterial(env);
    if (!km) { receiptsDegraded = true; return null; }
    const stub = env.TOOL_STATS.get(env.TOOL_STATS.idFromName("global"));
    const body = { ...fields, kid: km.kid };
    const res = await stub.fetch("https://tool-stats/receipt-reserve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) { receiptsDegraded = true; return null; }
    const { receipt_hash } = await res.json();
    const sigBuf = await crypto.subtle.sign(
      { name: "Ed25519" }, km.privateKey,
      new TextEncoder().encode(receipt_hash));
    const sig = b64urlEncode(sigBuf);
    const att = await stub.fetch("https://tool-stats/receipt-attach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ receipt_id: fields.receipt_id, sig }),
    });
    if (!att.ok) { receiptsDegraded = true; return null; }
    return {
      receipt_id: fields.receipt_id,
      receipt_hash,
      kid: km.kid,
      lookup: `https://dpa-mcp.jzeichner.workers.dev/receipts/${fields.receipt_id}`,
      verify: `https://dpa-mcp.jzeichner.workers.dev/receipts/verify`,
    };
  } catch {
    receiptsDegraded = true;
    return null;
  }
}

// Attaches a receipt to a tools/call result (as result._meta.receipt)
// when receipts are live. Best-effort by design: any failure leaves
// the caller's result untouched and degrades /health instead.
async function maybeReceipt(env, o) {
  if (!RECEIPTS_ENABLED) return;
  try {
    const payload = payloadOf(o.result);
    const fallbackText = (o.result && o.result.content &&
      o.result.content[0] && o.result.content[0].text) || "";
    const resultHash = await fleetSha256Hex(
      canonicalJson(payload !== null ? payload : fallbackText));
    let freshness;
    if (payload && payload.generated_at) {
      freshness = { generated_at: payload.generated_at, data: payload.data || null };
    } else {
      let block = null;
      try { block = await dataBlockSafe(env); } catch { /* stamp only */ }
      freshness = { generated_at: new Date().toISOString(), data: block };
    }
    const meta = await writeReceipt(env, {
      receipt_id: uuidv7(),
      server: REGISTRY_NAME + "@" + SERVER_INFO.version,
      chassis: CHASSIS_VERSION,
      ts: new Date().toISOString(),
      requester_key_id: o.keyHash || "anon",
      auth_tier: o.keyed && o.auth ? o.auth.tier : "anon",
      tool: o.name,
      args_hash: await fleetSha256Hex(canonicalJson(o.args || {})),
      result_state: o.state,
      result_hash: resultHash,
      data_source: SOURCE,
      data_freshness: freshness,
      policy_result: o.policy,
    });
    if (meta) {
      o.result._meta = { ...(o.result._meta || {}), receipt: meta };
    }
  } catch {
    receiptsDegraded = true;
  }
}

async function receiptGetStored(env, id) {
  const stub = env.TOOL_STATS.get(env.TOOL_STATS.idFromName("global"));
  const res = await stub.fetch(
    "https://tool-stats/receipt-get?id=" + encodeURIComponent(id));
  if (!res.ok) return null;
  const body = await res.json().catch(() => null);
  return body && body.receipt ? body.receipt : null;
}

async function receiptGetByHash(env, hash) {
  const stub = env.TOOL_STATS.get(env.TOOL_STATS.idFromName("global"));
  const res = await stub.fetch(
    "https://tool-stats/receipt-get?hash=" + encodeURIComponent(hash));
  if (!res.ok) return null;
  const body = await res.json().catch(() => null);
  return body && body.receipt ? body.receipt : null;
}

// POST /receipts/verify: verifies a receipt document the caller
// already holds. Unauthenticated by design (it verifies documents,
// it does not disclose them).
async function receiptVerify(env, receipt) {
  const km = await receiptKeyMaterial(env);
  if (!km) return null;
  const out = {
    receipt_id: receipt && receipt.receipt_id || null,
    valid: false,
    signature_valid: false,
    hash_valid: false,
    stored_hash_matches: null,
    chain_intact_to: null,
    chain_anchor: null,
    stored: false,
  };
  if (!receipt || typeof receipt !== "object" || !receipt.receipt_hash) return out;
  const { receipt_hash, sig, ...rest } = receipt;
  const recomputed = await fleetSha256Hex(canonicalJson(rest));
  out.hash_valid = recomputed === receipt_hash;
  if (sig) {
    try {
      out.signature_valid = await crypto.subtle.verify(
        { name: "Ed25519" }, km.publicKey, b64urlDecode(sig),
        new TextEncoder().encode(receipt_hash));
    } catch { out.signature_valid = false; }
  }
  // Chain walk over the stored copy, link by link, as far as the
  // stored chain reaches.
  const stored = await receiptGetStored(env, receipt.receipt_id);
  if (stored) {
    out.stored = true;
    out.stored_hash_matches = stored.receipt_hash === receipt.receipt_hash;
    const genesis = await receiptGenesis();
    let cur = stored;
    let guard = 0;
    while (cur && guard < 500) {
      guard += 1;
      out.chain_intact_to = cur.receipt_id;
      out.chain_anchor = cur.prev_hash;
      if (cur.prev_hash === genesis) break;
      const prev = await receiptGetByHash(env, cur.prev_hash);
      if (!prev) break;
      cur = prev;
    }
  }
  // A receipt is valid only when the body recomputes to its claimed
  // hash, the signature covers that hash, and (when a stored copy
  // exists) the document is the stored receipt, not an edited copy.
  out.valid = !!(out.hash_valid && out.signature_valid &&
    (!out.stored || out.stored_hash_matches));
  return out;
}

// ---------------------------------------------------------------------------
// Trust page (GET /trust): everything on it is read or run at request
// time. The golden sample is the server's configured golden tool call
// (config "golden": {tool, args}), executed live for this page.
// ---------------------------------------------------------------------------

async function trustPage(env) {
  let data = null;
  try { data = await loadData(env); } catch { data = null; }
  let block = null;
  try { block = data ? dataBlock(data) : await dataBlockSafe(env); }
  catch { block = null; }

  const toolRows = Object.entries(TOOLS).map(([name, t]) => {
    const ex = t.example
      ? `<br>Example call: <code>${escHtml(name)} ${escHtml(t.example)}</code>`
      : "";
    return `<li><strong>${escHtml(name)}</strong>: ${escHtml(t.title || name)}.${ex}</li>`;
  }).join("\n");

  let goldenHtml = "<p>No golden sample is configured for this server.</p>";
  if (GOLDEN && GOLDEN.tool && TOOLS[GOLDEN.tool]) {
    try {
      const result = await TOOLS[GOLDEN.tool].run(
        GOLDEN.args || {}, data,
        { env, auth: null, authStatus: "trust_page_sample" });
      const blocks = (result && result.content) || [];
      const main = blocks[0] && blocks[0].text ? blocks[0].text : "";
      const src = blocks[1] && blocks[1].text ? blocks[1].text : SOURCE_LINE;
      goldenHtml =
        `<p>Tool <code>${escHtml(GOLDEN.tool)}</code> called with ` +
        `<code>${escHtml(JSON.stringify(GOLDEN.args || {}))}</code> when ` +
        `this page was generated:</p>\n<pre>${escHtml(main.slice(0, 4000))}</pre>\n` +
        `<p>${escHtml(src)}</p>`;
    } catch (e) {
      goldenHtml =
        `<p>The sample call (${escHtml(GOLDEN.tool)}) failed when this ` +
        `page was generated: ${escHtml(e.message)}</p>`;
    }
  }

  const receiptsHtml = RECEIPTS_ENABLED
    ? `<p>Receipts are enabled on this server: every tool result carries a ` +
      `<code>receipt_id</code> and <code>receipt_hash</code> in its metadata. ` +
      `Signing keys: <a href="/.well-known/receipt-keys.json">/.well-known/receipt-keys.json</a>. ` +
      `Verify a receipt you hold: POST to <code>/receipts/verify</code>. ` +
      `Look up one of your own receipts: GET <code>/receipts/{receipt_id}</code> ` +
      `with your fleet key.</p>`
    : `<p>Receipts are not enabled on this server.</p>`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escHtml(SEO_TITLE || (SERVER_INFO.title + ": trust page"))}</title>
<meta name="description" content="${escHtml(SEO_DESCRIPTION || CARD_DESCRIPTION)}">
<meta name="robots" content="index, follow">
<link rel="canonical" href="https://dpa-mcp.jzeichner.workers.dev/trust">
<script type="application/ld+json">${trustJsonLd()}</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body { font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 52rem; padding: 0 1rem; line-height: 1.5; }
pre { background: #f4f4f4; padding: 1rem; overflow-x: auto; font-size: 0.85em; }
code { font-size: 0.95em; }
</style>
</head>
<body>
<h1>${escHtml(SERVER_INFO.title)}</h1>
<p>Trust page. Everything on this page is read from the live server or run live when the page is generated. Page generated at ${escHtml(new Date().toISOString())}.</p>

<h2>Server</h2>
<ul>
<li>Registry name: <code>${escHtml(REGISTRY_NAME)}</code></li>
<li>Server version: ${escHtml(SERVER_INFO.version)}. Fleet chassis: v${escHtml(CHASSIS_VERSION)}.</li>
<li>MCP endpoint: <code>${escHtml(MCP_ENDPOINT)}</code></li>
<li>Health: <a href="/health">/health</a> (this page rendering means the server is up).</li>
<li>Server card: <a href="/server-card">/server-card</a>. Agent summary: <a href="/llms.txt">/llms.txt</a>.</li>
</ul>

<h2>Data</h2>
<p>${escHtml(SOURCE_LINE)}</p>
<pre>${escHtml(JSON.stringify(block, null, 2))}</pre>

<h2>Tools and worked examples</h2>
<ul>
${toolRows}
</ul>

<h2>Live sample result</h2>
${goldenHtml}

<h2>Privacy</h2>
<p><a href="/privacy">/privacy</a></p>

<h2>Receipts</h2>
${receiptsHtml}

<h2>Access</h2>
<p>Anonymous callers get ${ANON_DAILY_CAP} tool calls per day. A free API key raises the limit to ${KEYED_DAILY_CAP} per day. ${escHtml(FLEET_KEY_SENTENCE)} Sign up at <a href="${escHtml(KEY_SIGNUP_URL)}">${escHtml(KEY_SIGNUP_URL)}</a> and send the key as an Authorization: Bearer header.</p>
</body>
</html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=120",
    },
  });
}

// ---------------------------------------------------------------------------
// HTTP entry
// ---------------------------------------------------------------------------

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-Id",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

function withCors(res) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function jsonWithType(payload, contentType, extraHeaders) {
  return new Response(JSON.stringify(payload, null, 2), {
    headers: { "Content-Type": contentType, ...(extraHeaders || {}) },
  });
}

async function indexPayload(env) {
  return {
    name: `${SERVER_INFO.title} — MCP Server`,
    chassis_version: CHASSIS_VERSION,
    description: CARD_DESCRIPTION,
    mcp_endpoint: MCP_ENDPOINT,
    protocol: `MCP over Streamable HTTP (JSON-RPC 2.0), protocols ${SUPPORTED_PROTOCOL_VERSIONS.join(", ")}`,
    tools: Object.keys(TOOLS),
    tier: `free: ${ANON_DAILY_CAP} anonymous tool calls/day, ${KEYED_DAILY_CAP}/day with a free API key`,
    server_card: `https://${"dpa-mcp.jzeichner.workers.dev"}/server-card`,
    ai_catalog: `https://${"dpa-mcp.jzeichner.workers.dev"}/.well-known/ai-catalog.json`,
    llms_txt: `https://${"dpa-mcp.jzeichner.workers.dev"}/llms.txt`,
    trust_page: `https://${"dpa-mcp.jzeichner.workers.dev"}/trust`,
    receipts: RECEIPTS_ENABLED ? "enabled on this server" : "not enabled on this server",
    human_page: HUMAN_URL,
    data: await dataBlockSafe(env),
  };
}

export default {
  async fetch(request, env, cfCtx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method === "GET" && path === "/admin/tool-stats") {
      // Fleet admin gate: X-Admin-Secret must match the ADMIN_SECRET
      // worker secret. Fails closed when unset.
      const secret = request.headers.get("X-Admin-Secret") || "";
      if (!env.ADMIN_SECRET || secret !== env.ADMIN_SECRET || !env.TOOL_STATS) {
        return withCors(Response.json({ error: "forbidden" }, { status: 403 }));
      }
      const stub = env.TOOL_STATS.get(env.TOOL_STATS.idFromName("global"));
      const res = await stub.fetch("https://tool-stats/read");
      const body = await res.json().catch(() => ({}));
      return withCors(Response.json({
        server: SERVER_INFO.name, version: SERVER_INFO.version,
        chassis: CHASSIS_VERSION, ...body,
      }));
    }
    if (request.method === "GET" && path === "/health") {
      return withCors(Response.json({ ok: true, server: SERVER_INFO.name, version: SERVER_INFO.version, chassis: CHASSIS_VERSION, receipts: !RECEIPTS_ENABLED ? "disabled" : receiptsDegraded ? "degraded" : (env && env.RECEIPT_SIGNING_KEY ? "live" : "absent") }));
    }
    if (request.method === "GET" && (path === "/server-card" || path === "/mcp/server-card")) {
      return withCors(jsonWithType(serverCard(), "application/mcp-server-card+json", {
        "Cache-Control": "public, max-age=3600",
      }));
    }
    if (request.method === "GET" && path === "/.well-known/ai-catalog.json") {
      return withCors(jsonWithType(aiCatalog(), "application/ai-catalog+json", {
        "Cache-Control": "public, max-age=300",
      }));
    }
    if (request.method === "GET" && path === "/.well-known/glama.json") {
      return withCors(jsonWithType(glamaJson(), "application/json", {
        "Cache-Control": "public, max-age=300",
      }));
    }
    if (request.method === "GET" && (path === "/.well-known/skills/index.json" || path === "/.well-known/agent-skills/index.json")) {
      if (!SKILLS.length) return withCors(Response.json({ error: "no skills published" }, { status: 404 }));
      return withCors(Response.json(await skillsWellKnownIndex(url.origin), {
        headers: { "Cache-Control": "public, max-age=300" },
      }));
    }
    const skillMdMatch = /^\/.well-known\/(?:skills|agent-skills)\/([a-z0-9][a-z0-9-]*)\/SKILL\.md$/.exec(path);
    if (request.method === "GET" && skillMdMatch) {
      const sk = SKILLS.find((x) => x.name === skillMdMatch[1]);
      if (!sk) return withCors(Response.json({ error: "unknown skill" }, { status: 404 }));
      return withCors(new Response(sk.content, {
        headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "public, max-age=300" },
      }));
    }
    if (request.method === "GET" && (path === "/privacy" || path === "/privacy/")) {
      if (!PRIVACY) return withCors(new Response("privacy page not published for this server", { status: 404 }));
      return withCors(new Response(PRIVACY, {
        headers: { "Content-Type": "text/markdown; charset=utf-8" },
      }));
    }
    if (request.method === "GET" && path === "/robots.txt") {
      return withCors(new Response(robotsTxt(), {
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" },
      }));
    }
    if (request.method === "GET" && path === "/sitemap.xml") {
      return withCors(new Response(sitemapXml(), {
        headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" },
      }));
    }
    if (request.method === "GET" && path === "/.well-known/mcp/server-card.json") {
      if (WELLKNOWN_CARD) {
        return withCors(jsonWithType(WELLKNOWN_CARD, "application/json", {
          "Cache-Control": "public, max-age=3600",
        }));
      }
      return withCors(jsonWithType(serverCard(), "application/mcp-server-card+json", {
        "Cache-Control": "public, max-age=3600",
      }));
    }
    if (request.method === "GET" && path === "/llms.txt") {
      return withCors(new Response(llmsTxt(), {
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" },
      }));
    }
    if (request.method === "GET" && (path === "/" || path === "/mcp")) {
      return withCors(Response.json(await indexPayload(env || {}), {
        headers: { "Cache-Control": "public, max-age=300" },
      }));
    }
    if (request.method === "GET" && path === "/trust") {
      return withCors(await trustPage(env || {}));
    }
    if (request.method === "GET" && path === "/.well-known/receipt-keys.json") {
      const km = RECEIPTS_ENABLED ? await receiptKeyMaterial(env || {}) : null;
      if (!km) {
        return withCors(Response.json({ error: "receipts not enabled on this server" }, { status: 404 }));
      }
      return withCors(jsonWithType({
        keys: [{
          kid: km.kid, alg: "Ed25519", public_key: km.publicX,
          valid_from: km.validFrom,
        }],
      }, "application/json", { "Cache-Control": "public, max-age=300" }));
    }
    const receiptIdMatch = /^\/receipts\/([0-9a-fA-F-]{36})$/.exec(path);
    if (request.method === "GET" && receiptIdMatch) {
      if (!receiptsLive(env || {})) {
        return withCors(Response.json({ error: "receipts not enabled on this server" }, { status: 404 }));
      }
      const rec = await receiptGetStored(env, receiptIdMatch[1]);
      if (!rec) {
        return withCors(Response.json({ error: "receipt not found" }, { status: 404 }));
      }
      // A receipt is evidence about its requester: readable by the
      // fleet key that made the call (hash match) or the operator.
      const adminOk = !!(env.ADMIN_SECRET &&
        (request.headers.get("X-Admin-Secret") || "") === env.ADMIN_SECRET);
      let keyOk = false;
      const rawKey = extractBearerKey(request);
      if (rawKey && rawKey.startsWith(KEY_PREFIX)) {
        keyOk = (await hashKey(rawKey)) === rec.requester_key_id;
      }
      if (!adminOk && !keyOk) {
        return withCors(Response.json({
          error: "forbidden: present the fleet key that made this call, or the admin secret",
        }, { status: 403 }));
      }
      return withCors(Response.json(rec));
    }
    if (request.method === "POST" && path === "/receipts/verify") {
      if (!receiptsLive(env || {})) {
        return withCors(Response.json({ error: "receipts not enabled on this server" }, { status: 404 }));
      }
      let vbody;
      try { vbody = await request.json(); } catch {
        return withCors(Response.json({ error: "invalid json" }, { status: 400 }));
      }
      const vout = await receiptVerify(env || {}, vbody && vbody.receipt);
      if (!vout) {
        return withCors(Response.json({ error: "receipts not enabled on this server" }, { status: 404 }));
      }
      return withCors(Response.json(vout));
    }
    if (request.method === "POST" && (path === "/" || path === "/mcp")) {
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      if (rateLimited(ip)) {
        return withCors(Response.json(rpcError(null, -32002, "rate limit exceeded (free tier)"), { status: 429 }));
      }
      let body;
      try {
        body = await request.json();
      } catch {
        return withCors(Response.json(rpcError(null, -32700, "parse error"), { status: 400 }));
      }
      const ctx = {
        request,
        env: env || {},
        authCache: new Map(),
        waitUntil: cfCtx && typeof cfCtx.waitUntil === "function"
          ? cfCtx.waitUntil.bind(cfCtx) : null,
      };
      const messages = Array.isArray(body) ? body : [body];
      const responses = [];
      for (const msg of messages) {
        const out = await handleRpc(msg, env || {}, ctx);
        if (out) responses.push(out);
      }
      if (!responses.length) return withCors(new Response(null, { status: 202 }));
      return withCors(Response.json(Array.isArray(body) ? responses : responses[0]));
    }
    return withCors(Response.json({ error: "not found" }, { status: 404 }));
  },
};
