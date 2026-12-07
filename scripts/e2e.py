#!/usr/bin/env python3
"""Headless verification + screenshots for the SentinelGecko console.

Runs against the built console served by src/server.ts, opens every screen in
Chromium, fails on console errors / page errors / 4xx-5xx API responses and
writes the screenshots used in the README.

    BASE_URL=http://127.0.0.1:8787 python3 scripts/e2e.py
"""
import json
import os
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://127.0.0.1:8787")
OUT = os.environ.get("OUT_DIR", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "screenshots"))
os.makedirs(OUT, exist_ok=True)

# `capture=1` makes the app pin sticky chrome so tall screenshots are exact.
def url(path: str) -> str:
    """Add capture=1 to the query, keeping any #hash at the end."""
    path, _, frag = path.partition("#")
    sep = "&" if "?" in path else "?"
    out = f"{BASE}{path}{sep}capture=1"
    return f"{out}#{frag}" if frag else out


def api(path):
    with urllib.request.urlopen(BASE + path, timeout=60) as r:
        return json.loads(r.read().decode())


def main():
    health = api("/api/health")
    print("health:", health["ok"], "key:", health["hasApiKey"])

    pools = api("/api/pools?limit=20")["pools"]
    risky = next((p for p in pools if (p.get("reserveUsd") or 0) < 3000 and p["baseToken"]["address"]), pools[0])
    risky_mint = risky["baseToken"]["address"]
    print("risky demo mint:", risky["baseToken"]["symbol"], risky_mint, risky.get("reserveUsd"))

    problems = []

    def snap(page, name):
        page.evaluate("window.scrollTo(0, 0)")
        page.wait_for_timeout(300)
        width = page.evaluate("document.documentElement.clientWidth")
        height = page.evaluate(
            "(() => { const el = document.querySelector('.page');"
            " const h = el ? el.getBoundingClientRect().height + 96 : document.documentElement.scrollHeight;"
            " return Math.min(2380, Math.round(h)); })()"
        )
        page.screenshot(path=os.path.join(OUT, name), clip={"x": 0, "y": 0, "width": width, "height": min(height, 2600)})

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1680, "height": 2400}, device_scale_factor=2)

        console_errors = []

        def on_console(msg):
            if msg.type == "error" and "Failed to load resource" not in msg.text:
                console_errors.append(msg.text)

        page.on("console", on_console)
        page.on("pageerror", lambda e: problems.append(f"pageerror: {e}"))
        page.on(
            "response",
            lambda r: problems.append(f"HTTP {r.status} {r.url}") if r.status >= 400 and "/api/" in r.url else None,
        )
        page.on("requestfailed", lambda r: problems.append(f"requestfailed {r.url}") if "/api/" in r.url else None)

        # 1. sentinel -------------------------------------------------------
        page.goto(url("/#sentinel"), wait_until="networkidle", timeout=90000)
        page.wait_for_selector("table.data tbody tr", timeout=60000)
        time.sleep(1.6)
        snap(page, "sentinel.png")
        print("sentinel rows:", page.locator("table.data tbody tr").count())

        # 2. guard — clean token -------------------------------------------
        page.goto(
            url("/?mint=DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263&amountSol=1#guard"),
            wait_until="networkidle",
            timeout=90000,
        )
        page.wait_for_selector("text=Audit receipt", timeout=60000)
        time.sleep(1.3)
        snap(page, "guard-pass.png")
        print("pass verdict:", page.locator(".verdict").first.inner_text())

        # 3. guard — risky token -------------------------------------------
        page.goto(url(f"/?mint={risky_mint}&amountSol=1#guard"), wait_until="networkidle", timeout=90000)
        page.wait_for_selector("text=Audit receipt", timeout=60000)
        time.sleep(1.3)
        snap(page, "guard-risky.png")
        print("risky verdict:", page.locator(".verdict").first.inner_text())

        # 4. MCP ------------------------------------------------------------
        page.goto(url("/#mcp"), wait_until="networkidle", timeout=90000)
        page.wait_for_selector("text=Tools exposed", timeout=60000)
        page.get_by_role("button", name="Run").click()
        page.wait_for_selector("text=verdict", timeout=90000)
        time.sleep(1.0)
        snap(page, "mcp.png")

        # 5. docs -----------------------------------------------------------
        page.goto(url("/#docs"), wait_until="networkidle", timeout=90000)
        page.wait_for_selector("text=Architecture", timeout=60000)
        time.sleep(0.8)
        snap(page, "docs.png")

        # 6. mobile sentinel -------------------------------------------------
        mobile = browser.new_page(viewport={"width": 414, "height": 900}, device_scale_factor=2)
        mobile.goto(url("/#sentinel"), wait_until="networkidle", timeout=90000)
        mobile.wait_for_selector("table.data tbody tr", timeout=60000)
        time.sleep(1.2)
        mobile.screenshot(path=os.path.join(OUT, "mobile.png"), full_page=True)

        browser.close()

    if console_errors:
        problems.append("console errors: " + " | ".join(console_errors[:8]))

    print("\nproblems:", len(problems))
    for pr in problems[:20]:
        print(" -", pr)
    if problems:
        sys.exit(1)


if __name__ == "__main__":
    main()
