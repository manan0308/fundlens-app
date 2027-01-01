"""Run FundLens under the deployed site navigation in a Playwright browser.

    python3 tests/integrated.py http://localhost:4488/ai-tinkering/fundlens/ firefox
    python3 tests/integrated.py http://localhost:4489/ai-tinkering/fundlens/ webkit

Targets a November preview in either classification mode. Set BROWSER_EXECUTABLE
to use a Playwright-compatible executable outside the normal installation.
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path

from playwright.sync_api import Page, expect, sync_playwright

import browser as checks


def layout(page: Page, stage: str) -> None:
    size = page.evaluate("[document.documentElement.scrollWidth,window.innerWidth]")
    assert size[0] <= size[1], (stage, size)
    if os.getenv("SCREENSHOTS"):
        folder = Path(os.environ["SCREENSHOTS"])
        folder.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=folder / f"{size[1]}-{stage}.png", full_page=True)


def verify(page: Page, url: str, same_day: bool, source: str) -> None:
    errors: list[str] = []
    external: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda req: external.append(req.url) if not req.url.startswith(url) else None)
    page.goto(url)
    expect(page.get_by_role("button", name="Add HDFC Mid Cap Fund")).to_be_visible()
    expect(page.locator("#ma-tools")).to_be_visible()
    expect(page.locator("[data-standalone-nav]")).to_be_hidden()
    repo = page.get_by_role("link", name="FundLens on GitHub")
    expect(repo).to_have_count(1)
    expect(repo).to_have_attribute("href", "https://github.com/manan0308/fundlens-app")
    page.get_by_role("button", name="How to use FundLens").click()
    expect(page.locator("#ma-help")).to_be_visible()
    page.get_by_role("button", name="Close guide").click()
    expect(page.locator("#ma-help")).to_be_hidden()
    layout(page, "start")

    page.get_by_role("button", name="Data and method").click()
    info = page.locator("#info")
    if same_day:
        expect(info).to_contain_text("market cap on 30 November 2026")
        expect(info.get_by_role("link", name=re.compile("Market cap source"))).to_have_attribute(
            "href", source
        )
    else:
        expect(info).to_contain_text("30 June 2026")
        expect(info.get_by_role("link", name="AMFI company list")).to_be_visible()
        assert "stockscans" not in page.content().lower()
    info.get_by_role("button", name="Close").click()
    page.get_by_role("button", name="Add HDFC Mid Cap Fund").click()
    weights = ["13.6%", "64.4%", "16.0%", "6.0%"] if same_day else ["11.0%", "66.8%", "16.2%", "6.0%"]
    expect(page.locator(".legend strong")).to_have_text(weights)
    expect(page.get_by_test_id("split-source")).to_have_text(
        "Holdings and market caps on 30 November 2026" if same_day
        else "Holdings on 30 November 2026 · AMFI sizes from 30 June 2026"
    )
    layout(page, "split")

    checks.add(page, checks.LARGE)
    expect(page.get_by_role("tab", name="Overlap")).to_have_attribute("aria-selected", "true")
    expect(page.get_by_test_id("answer")).to_have_text("4.6%")
    expect(page.get_by_test_id("verdict")).to_contain_text("9 stocks")
    if page.evaluate('matchMedia("(pointer: coarse)").matches'):
        expect(page.get_by_role("combobox")).not_to_be_focused()
    layout(page, "overlap")
    first = page.locator(".mirror details").first
    first.locator("summary").click()
    expect(first.get_by_role("link")).to_have_count(2)
    for source in first.get_by_role("link").all():
        expect(source).to_have_attribute("href", re.compile("^https://"))
    layout(page, "source")
    page.get_by_role("tab", name="Split").focus()
    page.keyboard.press("ArrowRight")
    expect(page.get_by_role("tab", name="Overlap")).to_be_focused()
    checks.edit(page)
    checks.value(page, checks.MID).fill("2 lakh")
    checks.value(page, checks.LARGE).fill("3 lakh")
    expect(page.get_by_test_id("edit-funds")).to_contain_text("₹5,00,000")
    checks.tab(page, "Stocks")
    expect(page.get_by_test_id("stock").first).to_contain_text(re.compile(r"₹30,\d{3}"))
    layout(page, "stocks")
    if page.viewport_size and page.viewport_size["width"] < 480:
        page.reload()
        page.get_by_role("button", name="Add HDFC Mid Cap Fund").tap()
        field = page.get_by_role("combobox", name="Search funds")
        field.tap()
        field.fill(checks.LARGE)
        page.get_by_role("option", name=checks.LARGE).first.tap()
        expect(page.get_by_test_id("answer")).to_have_text("4.6%")
        if page.evaluate('matchMedia("(pointer: coarse)").matches'):
            expect(field).not_to_be_focused()
    assert not errors, errors
    assert not external, external


def main() -> None:
    url = sys.argv[1].rstrip("/") + "/"
    name = sys.argv[2] if len(sys.argv) > 2 else "firefox"
    with sync_playwright() as pw:
        api = pw.request.new_context()
        manifest = api.get(url + "data/runtime-manifest.json").json()
        api.dispose()
        assert manifest["asOf"] == "2026-11-30", "Use a pinned November build"
        same_day = manifest.get("classificationAsOf") == manifest["asOf"]
        engine = {"firefox": pw.firefox, "webkit": pw.webkit, "chromium": pw.chromium}[name]
        browser = engine.launch(executable_path=os.getenv("BROWSER_EXECUTABLE"))
        for width in (390, 1280, 320):
            page = browser.new_page(
                viewport={"width": width, "height": 844},
                has_touch=width < 480,
                is_mobile=width < 480 if name != "firefox" else None,
                reduced_motion="reduce",
            )
            verify(page, url, same_day, manifest["classificationUrl"])
            print(name, manifest.get("classificationAsOf"), width, "passed")
            page.close()
        browser.close()


if __name__ == "__main__":
    main()
