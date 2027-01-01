"""Browser checks for the FundLens page. Needs Python Playwright with Chromium.

    npm run build:pinned && npm run preview -- --port 4173 &
    python3 tests/browser.py http://localhost:4173/ [screenshot-folder]
"""
from __future__ import annotations

import re
import sys
from collections.abc import Callable
from pathlib import Path

from playwright.sync_api import Page, expect, sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173/"
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
MID, LARGE, SBI = "HDFC Mid Cap Fund", "ICICI Prudential Large Cap Fund", "SBI Large Cap Fund"


def shot(page: Page, name: str) -> None:
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=True)


def add(page: Page, name: str) -> None:
    page.get_by_role("combobox", name="Search funds").fill(name)
    page.get_by_role("option", name=name).first.click()
    expect(page.get_by_label(f"Current value for {name}")).to_be_visible()


def pair(page: Page) -> None:
    add(page, MID)
    add(page, LARGE)
    expect(page.get_by_test_id("answer")).to_have_text("4.6%")


def start(page: Page) -> None:
    expect(page.get_by_role("heading", level=1)).to_have_text("What do your funds really own?")
    expect(page.get_by_role("button", name=re.compile(r"534 funds"))).to_be_visible()
    shot(page, "start")
    page.get_by_role("button", name="Add HDFC Mid Cap Fund").click()
    expect(page.get_by_test_id("answer")).to_have_text("66.8%")
    expect(page.get_by_test_id("verdict")).to_contain_text("mid cap")


def overlap(page: Page) -> None:
    pair(page)
    expect(page.get_by_test_id("verdict")).to_contain_text("9 stocks")
    expect(page.get_by_test_id("stock")).to_have_count(6)
    shot(page, "pair")
    page.get_by_role("button", name="Show all 9").click()
    expect(page.get_by_test_id("stock")).to_have_count(9)
    page.get_by_role("button", name=re.compile("United Spirits")).click()
    expect(page.get_by_role("link", name=re.compile(MID)).first).to_have_attribute("href", re.compile("^https://"))
    page.get_by_role("button", name="All stocks").click()
    expect(page.get_by_text("142 stocks")).to_be_visible()


def search_all_funds(page: Page) -> None:
    box = page.get_by_role("combobox", name="Search funds")
    expect(page.get_by_role("button", name=re.compile("534 funds"))).to_be_visible()
    page.keyboard.press("ControlOrMeta+k")
    expect(box).to_be_focused()
    box.fill("quant small")
    page.keyboard.press("Enter")
    expect(page.get_by_label("Current value for quant Small Cap Fund")).to_be_visible()
    box.fill("zzzz")
    expect(page.get_by_text("No fund matches")).to_be_visible()


def three_funds(page: Page) -> None:
    pair(page)
    add(page, SBI)
    expect(page.get_by_test_id("answer")).to_have_text("53.7%")
    expect(page.get_by_test_id("pair")).to_have_count(3)
    page.get_by_test_id("pair").nth(1).click()
    expect(page.get_by_test_id("answer")).to_have_text("4.6%")
    shot(page, "three")
    page.get_by_role("button", name=f"Remove {SBI}").click()
    expect(page.get_by_test_id("pair")).to_have_count(0)


def amounts(page: Page) -> None:
    pair(page)
    page.get_by_label(f"Current value for {MID}").fill("2 lakh")
    expect(page.get_by_text("Add an amount for 1 more fund")).to_be_visible()
    page.get_by_label(f"Current value for {LARGE}").fill("abc")
    expect(page.get_by_text("Try 50000 or 5 lakh")).to_be_visible()
    page.get_by_label(f"Current value for {LARGE}").fill("3 lakh")
    expect(page.get_by_role("heading", name=re.compile("₹5,00,000"))).to_be_visible()
    # ICICI Bank: 10.16% of 3 lakh, none in the mid-cap fund.
    expect(page.get_by_test_id("stock").first).to_contain_text(re.compile(r"₹30,\d{3}"))
    shot(page, "amounts")
    page.get_by_role("button", name="Clear all").click()
    page.get_by_role("button", name="Undo").click()
    expect(page.get_by_label(f"Current value for {MID}")).to_have_value("2 lakh")


def paste(page: Page) -> None:
    page.get_by_role("button", name="Paste a list").click()
    page.get_by_label("Paste your funds").fill(f"Fund name\tCurrent value\n{MID}\t2 lakh\n{LARGE}\t3 lakh\nNot A Real Fund\t1 lakh")
    expect(page.get_by_text("No unique match")).to_be_visible()
    shot(page, "paste")
    page.get_by_role("button", name="Add 2 funds").click()
    expect(page.get_by_label(f"Current value for {MID}")).to_have_value(re.compile("200000|2 lakh"))
    expect(page.get_by_label("Paste your funds")).to_have_value(re.compile("Not A Real Fund"))


def copy_for_ai(page: Page) -> None:
    pair(page)
    page.get_by_label(f"Current value for {MID}").fill("234567")
    page.get_by_role("button", name="Copy for AI").click()
    preview = page.get_by_label("AI copy preview")
    expect(preview).to_have_value(re.compile("HDFC Mid Cap Fund"))
    assert "234567" not in preview.input_value(), "amounts must be left out by default"
    shot(page, "copy")
    page.get_by_role("button", name="Copy text").click()
    expect(page.get_by_text("Copied.")).to_be_visible()


def one_fund_and_info(page: Page) -> None:
    pair(page)
    page.get_by_role("button", name=f"See what {MID} holds").click()
    expect(page.get_by_role("heading", name=f"Inside {MID}")).to_be_visible()
    expect(page.get_by_role("link", name=f"Official disclosure for {MID}")).to_have_attribute("href", re.compile("^https://"))
    page.get_by_role("button", name=re.compile("534 funds")).click()
    expect(page.get_by_text("42 fund houses")).to_be_visible()
    shot(page, "info")


def stock_failure(page: Page) -> None:
    page.route("**/stocks-*.json", lambda route: route.abort())
    add(page, MID)
    expect(page.get_by_role("alert")).to_contain_text("could not load")
    page.unroute("**/stocks-*.json")
    page.get_by_role("button", name="Try again").click()
    expect(page.get_by_test_id("stock").first).to_be_visible()


def many_funds(page: Page) -> None:
    """More than 20 funds sends the pair calculation to the worker."""
    box = page.get_by_role("combobox", name="Search funds")
    box.fill("large cap")
    expect(page.get_by_role("option").nth(23)).to_be_attached()
    names = [n.split("\n")[0] for n in page.get_by_role("option").locator("strong").all_inner_texts()[:24]]
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Paste a list").click()
    assert len(names) == 24, names
    page.get_by_label("Paste your funds").fill("\n".join(names))
    page.get_by_role("button", name=re.compile(r"Add \d+ funds")).click()
    expect(page.get_by_test_id("answer")).to_have_text(re.compile(r"\d+\.\d%"))


CHECKS: list[Callable[[Page], None]] = [start, overlap, search_all_funds, three_funds, amounts, paste, copy_for_ai, one_fund_and_info, stock_failure, many_funds]


def main() -> int:
    failures = 0
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for check in CHECKS:
            context = browser.new_context(viewport={"width": 1280, "height": 900}, permissions=["clipboard-read", "clipboard-write"])
            page = context.new_page()
            page.set_default_timeout(5000)
            expect.set_options(timeout=5000)
            errors: list[str] = []
            page.on("pageerror", lambda e, errors=errors: errors.append(str(e)))
            try:
                page.goto(URL)
                check(page)
                assert not errors, errors
                print("ok  ", check.__name__)
            except Exception as error:  # report every check, then fail the run
                failures += 1
                print("FAIL", check.__name__, str(error).strip().splitlines()[0][:220])
            context.close()
        for width in (320, 390, 768):
            page = browser.new_page(viewport={"width": width, "height": 844})
            page.goto(URL)
            try:
                pair(page)
                for name in (MID, LARGE):
                    page.get_by_label(f"Current value for {name}").fill("2 lakh")
                shot(page, f"phone-{width}")
                extra = page.evaluate("document.documentElement.scrollWidth - innerWidth")
                small = page.evaluate("[...document.querySelectorAll('button,input')].filter(e => e.getBoundingClientRect().height < 43.5).map(e => e.getAttribute('aria-label') || e.textContent)")
                row = page.locator(".funds li").first.bounding_box()
                remove = page.get_by_role("button", name=f"Remove {MID}").bounding_box()
                assert row and remove and remove["x"] > row["x"] + row["width"] / 2, "remove button wrapped"
                assert extra <= 0, f"{extra}px sideways overflow"
                assert not small, f"targets under 44px: {small}"
                print("ok   width", width)
            except Exception as error:
                failures += 1
                print("FAIL width", width, str(error).strip().splitlines()[0][:220])
            page.close()
        browser.close()
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
