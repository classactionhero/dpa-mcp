#!/usr/bin/env python3
"""Refresh check for the DPA dataset: verifies every source_url in
programs.json is reachable, writes freshness.json and refresh.log.
Usage: python3 refresh.py"""
import json, os, urllib.request, urllib.error
from datetime import datetime, timezone
HERE = os.path.dirname(os.path.abspath(__file__))

def main():
    with open(os.path.join(HERE, "programs.json")) as f:
        programs = json.load(f)
    urls = sorted({p["source_url"] for p in programs})
    results = {}
    for url in urls:
        req = urllib.request.Request(url, method="GET")
        req.add_header("User-Agent", "dpa-mcp-refresh/1.0")
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                r.read(512)
                results[url] = r.status
        except urllib.error.HTTPError as e:
            results[url] = e.code
        except Exception as e:
            results[url] = f"error: {e}"
    ok = [u for u, s in results.items() if s == 200]
    failed = {u: s for u, s in results.items() if s != 200}
    states = sorted({p["state"] for p in programs})
    freshness = {
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "programs": len(programs),
        "states": len([s for s in states if s != "US"]),
        "jurisdictions_including_national": len(states),
        "unique_source_urls": len(urls),
        "urls_ok": len(ok),
        "urls_failed": failed,
        "url_status": results,
    }
    with open(os.path.join(HERE, "freshness.json"), "w") as f:
        json.dump(freshness, f, indent=1)
    with open(os.path.join(HERE, "refresh.log"), "a") as f:
        f.write(f"{freshness['checked_at']} programs={len(programs)} states={freshness['states']} urls_ok={len(ok)}/{len(urls)} failed={failed}\n")
    print(json.dumps(freshness, indent=1))

if __name__ == "__main__":
    main()
