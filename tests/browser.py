"""Browser checks for the FundLens page. Needs Python Playwright with Chromium.

    npm run build:pinned && npm run preview -- --port 4173 &
    python3 tests/browser.py http://localhost:4173/ [screenshot-folder]
"""
from __future__ import annotations

import csv
import io
import re
import sys
from collections.abc import Callable
from pathlib import Path

from playwright.sync_api import Locator, Page, expect, sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173/"
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
SAME_DAY = False
CLASSIFICATION_URL = ''
MID, LARGE, SBI = "HDFC Mid Cap Fund", "ICICI Prudential Large Cap Fund", "SBI Large Cap Fund"


def shot(page: Page, name: str) -> None:
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=True)


def add(page: Page, name: str) -> None:
    page.get_by_role("combobox", name="Search funds").fill(name)
    page.get_by_role("option", name=name).first.click()
    expect(page.get_by_role("status").filter(has_text=f"{name} added")).to_be_attached()


def tab(page: Page, name: str) -> None:
    page.get_by_role("tab", name=name).click()
    expect(page.get_by_role("tab", name=name)).to_have_attribute("aria-selected", "true")


def edit(page: Page) -> None:
    page.get_by_test_id("edit-funds").click()


def value(page: Page, name: str) -> Locator:
    return page.get_by_label(f"Current value for {name}")


def pair(page: Page) -> None:
    add(page, MID)
    add(page, LARGE)
    expect(page.get_by_test_id("edit-funds")).to_contain_text("2 funds")


def many(page: Page, count: int, amount: str = "") -> None:
    box = page.get_by_role("combobox", name="Search funds")
    box.fill("large cap")
    expect(page.get_by_role("option").nth(count - 1)).to_be_attached()
    names = [n.split("\n")[0] for n in page.get_by_role("option").locator("strong").all_inner_texts()[:count]]
    assert len(names) == count, names
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Paste a list").click()
    page.get_by_label("Paste your funds").fill("\n".join(f"{n}\t{amount}" if amount else n for n in names))
    page.get_by_role("button", name=f"Add {count} funds").click()
    expect(page.get_by_test_id("edit-funds")).to_contain_text(f"{count} funds")


def start(page: Page) -> None:
    expect(page.get_by_role("heading", level=1)).to_have_text("What do your funds really own?")
    expect(page.get_by_role("button", name=re.compile(r"534 funds"))).to_be_visible()
    expect(page.get_by_text("Nothing you enter is stored. This is only for analysis, not a recommendation.")).to_be_visible()
    shot(page, "start")
    page.get_by_role("button", name="Add HDFC Mid Cap Fund").click()
    sentence = "You hold 64.4% mid cap and 16.0% small cap." if SAME_DAY else "You hold 66.8% mid cap and 16.2% small cap."
    expect(page.get_by_test_id("split")).to_have_text(sentence)
    actual = page.locator(".legend strong").all_inner_texts()
    assert actual == (["13.6%", "64.4%", "16.0%", "6.0%"] if SAME_DAY else ["11.0%", "66.8%", "16.2%", "6.0%"]), actual
    tab(page, "Overlap")
    expect(page.get_by_text("Add another fund to see what they share")).to_be_visible()


def split(page: Page) -> None:
    """Combined split first, then each fund. Equal amounts are assumed out loud."""
    pair(page)
    expect(page.get_by_role("tab", name="Overlap")).to_have_attribute("aria-selected", "true")
    tab(page, "Split")
    # (13.595 + 83.926) / 2 and (64.399 + 10.762) / 2
    expected = "48.8% large cap and 37.6% mid cap." if SAME_DAY else "48.7% large cap and 38.0% mid cap."
    expect(page.get_by_test_id("split")).to_have_text("Together, you hold " + expected)
    expect(page.get_by_text("assumes the same amount in each fund")).to_be_visible()
    expect(page.get_by_test_id("fund-split")).to_have_count(2)
    edit(page)
    value(page, MID).fill("2 lakh")
    value(page, LARGE).fill("3 lakh")
    # 0.4 x 13.6 + 0.6 x 83.9
    expect(page.get_by_test_id("split")).to_contain_text("55.8% large cap" if SAME_DAY else "56.2% large cap")
    expect(page.get_by_text("assumes the same amount in each fund")).to_have_count(0)
    page.get_by_role("button", name=re.compile("^Large cap")).hover()
    expect(page.locator(".bar .mid.dim")).to_have_count(3)
    expect(page.locator(".bar .large.dim")).to_have_count(0)
    shot(page, "split")


def split_slides(page: Page) -> None:
    pair(page)
    tab(page, "Split")
    bar = page.locator(".bar .large").first
    assert "flex-grow" in bar.evaluate("e => getComputedStyle(e).transitionProperty")
    bar.evaluate("e => { e.dataset.same = 'yes' }")
    add(page, SBI)
    expect(page.locator(".bar .large").first).to_have_attribute("data-same", "yes")
    page.emulate_media(reduced_motion="reduce")
    assert bar.evaluate("e => parseFloat(getComputedStyle(e).transitionDuration)") == 0


def overlap(page: Page) -> None:
    pair(page)
    tab(page, "Overlap")
    expect(page.get_by_test_id("answer")).to_have_text("4.6%")
    expect(page.get_by_test_id("verdict")).to_contain_text("9 stocks")
    expect(page.get_by_test_id("pair")).to_have_count(1)
    expect(page.get_by_test_id("pair")).to_contain_text("HDFC Mid Cap + ICICI Prudential Large Cap")
    page.get_by_role("button", name="See the 9 stocks they share").click()
    expect(page.get_by_role("tab", name="Stocks")).to_have_attribute("aria-selected", "true")
    expect(page.get_by_test_id("stock")).to_have_count(6)
    page.get_by_role("button", name="Next").click()
    expect(page.get_by_test_id("stock")).to_have_count(3)
    expect(page.get_by_text("7 to 9 of 9")).to_be_visible()
    page.get_by_role("button", name="All stocks").click()
    expect(page.get_by_text("1 to 6 of 142")).to_be_visible()


def stock_opens(page: Page) -> None:
    """Tapping a stock lists every fund that holds it."""
    many(page, 16, "1 lakh")
    tab(page, "Stocks")
    row = page.get_by_test_id("stock").first
    expect(row).to_contain_text(re.compile(r"\d+ more"))
    more = int(re.search(r"(\d+) more", row.inner_text()).group(1))
    row.get_by_role("button").click()
    expect(row.get_by_role("link")).to_have_count(more + 2)
    expect(row.get_by_role("link").first).to_have_attribute("href", re.compile("^https://"))
    shot(page, "stock-open")


def tabs_by_keyboard(page: Page) -> None:
    pair(page)
    page.get_by_role("tab", name="Split").focus()
    page.keyboard.press("ArrowRight")
    expect(page.get_by_role("tab", name="Overlap")).to_be_focused()
    expect(page.get_by_test_id("answer")).to_be_visible()


def search_all_funds(page: Page) -> None:
    box = page.get_by_role("combobox", name="Search funds")
    expect(page.get_by_role("button", name=re.compile("534 funds"))).to_be_visible()
    page.keyboard.press("ControlOrMeta+k")
    expect(box).to_be_focused()
    box.fill("quant small")
    page.keyboard.press("Enter")
    edit(page)
    expect(value(page, "quant Small Cap Fund")).to_be_visible()
    box.fill("zzzz")
    expect(page.get_by_text("No fund matches")).to_be_visible()


def three_funds(page: Page) -> None:
    pair(page)
    add(page, SBI)
    tab(page, "Overlap")
    expect(page.get_by_test_id("answer")).to_have_text("53.7%")
    expect(page.get_by_test_id("pair")).to_have_count(3)
    page.get_by_test_id("pair").nth(1).click()
    expect(page.get_by_test_id("answer")).to_have_text("4.6%")
    shot(page, "three")
    edit(page)
    page.get_by_role("button", name=f"Remove {SBI}").click()
    expect(page.get_by_test_id("pair")).to_have_count(1)


def amounts(page: Page) -> None:
    pair(page)
    edit(page)
    summary = page.get_by_test_id("edit-funds")
    value(page, MID).fill("2 lakh")
    expect(summary).to_contain_text("1 amount to add")
    value(page, LARGE).fill("abc")
    expect(page.get_by_text("Try 50000 or 5 lakh")).to_be_visible()
    summary.click()
    expect(summary).to_contain_text("1 amount to fix")
    summary.click()
    value(page, LARGE).fill("3 lakh")
    expect(summary).to_contain_text("₹5,00,000")
    tab(page, "Stocks")
    # ICICI Bank: 10.16% of 3 lakh, none in the mid-cap fund.
    expect(page.get_by_test_id("stock").first).to_contain_text(re.compile(r"₹30,\d{3}"))
    shot(page, "amounts")
    page.get_by_role("button", name="Clear all").click()
    page.get_by_role("button", name="Undo").click()
    expect(summary).to_contain_text("₹5,00,000")


def paste(page: Page) -> None:
    page.get_by_role("button", name="Paste a list").click()
    page.get_by_label("Paste your funds").fill(f"Fund name\tCurrent value\n{MID}\t2 lakh\n{LARGE}\t3 lakh\nNot A Real Fund\t1 lakh")
    expect(page.get_by_text("No unique match")).to_be_visible()
    shot(page, "paste")
    page.get_by_role("button", name="Add 2 funds").click()
    expect(page.get_by_test_id("edit-funds")).to_contain_text("₹5,00,000")
    expect(page.get_by_label("Paste your funds")).to_have_value(re.compile("Not A Real Fund"))


def copy_for_ai(page: Page) -> None:
    pair(page)
    edit(page)
    value(page, MID).fill("234567")
    page.get_by_role("button", name="Copy for AI").click()
    preview = page.get_by_label("AI copy preview")
    expect(preview).to_have_value(re.compile("HDFC Mid Cap Fund"))
    assert "234567" not in preview.input_value(), "amounts must be left out by default"
    page.get_by_role("button", name="Copy text").click()
    expect(page.get_by_text("Copied.")).to_be_visible()


def saved(page: Page, button: str) -> bytes:
    with page.expect_download() as waiting:
        page.get_by_role("button", name=button).click()
    path = Path(waiting.value.path())
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        (SHOTS / waiting.value.suggested_filename).write_bytes(path.read_bytes())
    return path.read_bytes()


def downloads(page: Page) -> None:
    many(page, 16, "234567")
    page.get_by_role("button", name="Download", exact=True).click()
    pdf = saved(page, "PDF summary")
    assert pdf.startswith(b"%PDF-") and pdf.rstrip().endswith(b"%%EOF"), pdf[:20]
    assert b"37,53,072" in pdf and b"not a recommendation" in pdf and b"30 November 2026" in pdf
    sheet = list(csv.reader(io.StringIO(saved(page, "Excel sheet").decode("utf-8-sig"))))
    assert sheet[0][:5] == ["Company", "ISIN", "Funds holding it", "Your money in it (INR)", "Share of your money %"], sheet[0]
    assert len(sheet[0]) == 5 + 16
    assert sheet[1][1].startswith("INE"), sheet[1]
    page.get_by_label("Leave out my amounts").check()
    assert b"37,53,072" not in saved(page, "PDF summary")
    private = saved(page, "Excel sheet").decode("utf-8-sig")
    assert "INR" not in private and "Company,ISIN" in private


def nothing_sent(page: Page) -> None:
    """Choosing funds, adding amounts and downloading must not send anything."""
    sent: list[str] = []
    page.on("request", lambda r: sent.append(r.url) if r.method != "GET" or "?" in r.url or not r.url.startswith((URL, "blob:", "data:")) else None)
    many(page, 3, "234567")
    page.get_by_role("button", name="Download", exact=True).click()
    saved(page, "PDF summary")
    assert not sent, sent
    assert page.evaluate("localStorage.length + sessionStorage.length + document.cookie.length") == 0


def one_fund_and_info(page: Page) -> None:
    pair(page)
    tab(page, "Split")
    expect(page.get_by_role("link", name=f"Official disclosure for {MID}")).to_have_attribute("href", re.compile("^https://"))
    page.get_by_role("button", name=f"See what {MID} holds").click()
    expect(page.get_by_role("heading", name=f"Inside {MID}")).to_be_visible()
    page.get_by_role("button", name=re.compile("534 funds")).click()
    expect(page.get_by_text("42 fund houses")).to_be_visible()
    if SAME_DAY:
        expect(page.get_by_text("rank companies by market cap on 30 November 2026")).to_be_visible()
        source = page.get_by_role("link", name=re.compile("Market cap source"))
        expect(source).to_have_attribute("href", CLASSIFICATION_URL)
    else:
        expect(page.get_by_text("We use the 30 June 2026 list.")).to_be_visible()
        expect(page.get_by_role("link", name="AMFI company list")).to_be_visible()
        expect(page.locator('a[href*="stockscans"]')).to_have_count(0)
    shot(page, "info")


def stock_failure(page: Page) -> None:
    page.route("**/stocks-*.json", lambda route: route.abort())
    add(page, MID)
    expect(page.get_by_test_id("split")).to_contain_text("64.4% mid cap" if SAME_DAY else "66.8% mid cap")
    tab(page, "Stocks")
    expect(page.get_by_role("alert")).to_contain_text("could not load")
    page.get_by_role("button", name="Download", exact=True).click()
    expect(page.get_by_text("Open the Stocks tab to try again")).to_be_visible()
    page.unroute("**/stocks-*.json")
    page.get_by_role("button", name="Try again").click()
    expect(page.get_by_test_id("stock").first).to_be_visible()


def many_funds(page: Page) -> None:
    """More than 20 funds sends the pair calculation to the worker."""
    many(page, 24)
    expect(page.get_by_test_id("fund-split")).to_have_count(6)
    page.get_by_role("button", name="Next").click()
    expect(page.get_by_text("7 to 12 of 24")).to_be_visible()
    tab(page, "Overlap")
    expect(page.get_by_test_id("answer")).to_have_text(re.compile(r"\d+\.\d%"))
    expect(page.get_by_text("1 to 6 of 276")).to_be_visible()


def stock_share(page: Page) -> None:
    """Each stock shows rupees and its share of all the money, once amounts are in."""
    pair(page)
    tab(page, "Stocks")
    expect(page.get_by_test_id("share")).to_have_count(0)
    edit(page)
    value(page, MID).fill("2 lakh")
    value(page, LARGE).fill("3 lakh")
    # ICICI Bank: 10.16% of 3 lakh, out of 5 lakh.
    expect(page.get_by_test_id("share").first).to_have_text("6.1%")
    expect(page.get_by_test_id("share")).to_have_count(6)


def nuggets(page: Page) -> None:
    """One fact at a time, never advice."""
    many(page, 16, "1 lakh")
    fact = page.get_by_test_id("nugget")
    expect(fact).to_have_text("HDFC Bank is in 14 of your 16 funds.")
    seen = {fact.inner_text()}
    for _ in range(5):
        before = fact.inner_text()
        page.get_by_role("button", name="Another").click()
        expect(fact).not_to_have_text(before)
        seen.add(fact.inner_text())
    assert len(seen) >= 4, seen
    assert any("422" in text for text in seen), seen
    assert not any(re.search(r"should|better|best|avoid|consider|NaN|undefined", text) for text in seen), seen
    shot(page, "nugget")


def circle_gap(page: Page) -> float:
    return page.evaluate("""() => {
        const [a, b] = [...document.querySelectorAll('.logo circle')].map(c => c.getBoundingClientRect());
        return Math.abs(b.x - a.x) / a.width;
    }""")


def motion(page: Page) -> None:
    """The figure counts to the exact overlap and the logo circles follow it."""
    pair(page)
    add(page, SBI)
    tab(page, "Overlap")
    answer = page.get_by_test_id("answer")
    expect(answer).to_have_text("53.7%")
    page.wait_for_function("document.querySelector('.logo').getAnimations({subtree: true}).length === 0")
    close = circle_gap(page)
    page.evaluate("""() => {
        const node = document.querySelector('[data-testid=answer]');
        window.frames_seen = new Set();
        new MutationObserver(() => window.frames_seen.add(node.textContent)).observe(node, {childList: true, characterData: true, subtree: true});
    }""")
    page.get_by_test_id("pair").nth(1).click()
    expect(answer).to_have_text("4.6%")
    assert page.evaluate("window.frames_seen.size") > 3, "the figure should count, not jump"
    page.wait_for_function("document.querySelector('.logo').getAnimations({subtree: true}).length === 0")
    assert circle_gap(page) > close + 0.1, "less overlap should move the circles apart"


def motion_off(page: Page) -> None:
    page.emulate_media(reduced_motion="reduce")
    pair(page)
    tab(page, "Overlap")
    expect(page.get_by_test_id("answer")).to_be_visible()
    assert page.get_by_test_id("answer").inner_text() == "4.6%"
    assert page.evaluate("parseFloat(getComputedStyle(document.querySelector('.logo circle')).transitionDuration)") == 0


def amount_units(page: Page) -> None:
    """Pick thousand, lakh or crore, or type the word. The next fund starts with the same unit."""
    pair(page)
    edit(page)
    summary = page.get_by_test_id("edit-funds")
    unit = page.get_by_label(f"Unit for {MID}")
    unit.select_option("lakh")
    value(page, MID).press_sequentially("2.5")
    expect(page.get_by_test_id("in-rupees").first).to_have_text("₹2,50,000")
    expect(page.get_by_label(f"Unit for {LARGE}")).to_have_value("lakh")
    value(page, LARGE).press_sequentially("1")
    expect(summary).to_contain_text("₹3,50,000")
    unit.select_option("thousand")
    expect(summary).to_contain_text("₹1,02,500")
    value(page, LARGE).fill("")
    value(page, LARGE).press_sequentially("2 crore")
    value(page, LARGE).blur()
    expect(value(page, LARGE)).to_have_value("2")
    expect(page.get_by_label(f"Unit for {LARGE}")).to_have_value("crore")
    expect(summary).to_contain_text("₹2,00,02,500")
    value(page, MID).fill("50000")
    unit.select_option("")
    expect(summary).to_contain_text("₹2,00,50,000")
    shot(page, "units")
    summary.click()
    summary.click()
    expect(value(page, LARGE)).to_have_value("2")
    expect(page.get_by_label(f"Unit for {LARGE}")).to_have_value("crore")


def whats_in_other(page: Page) -> None:
    add(page, MID)
    note = page.get_by_test_id("other-note").first
    expect(note).to_contain_text("6.0% cash, bonds, futures, unlisted shares and other items")
    expect(note).not_to_contain_text("size label")
    add(page, "Edelweiss Recently Listed IPO Fund")
    tab(page, "Split")
    # Half of (4.511 + 5.994). New listings have a size, so only the rest is left.
    expect(note).to_contain_text("5.3% cash, bonds")
    if SAME_DAY:
        expect(page.get_by_text("no size label")).to_have_count(0)
    else:
        expect(note).to_contain_text("37.3% shares with no size label")
    expect(page.get_by_test_id("fund-split").filter(has_text="Edelweiss")).to_contain_text(
        "4.5% other" if SAME_DAY else "79.0% other"
    )
    shot(page, "other")


def footer_at_bottom(page: Page) -> None:
    gap = "innerHeight - document.querySelector('footer').getBoundingClientRect().bottom"
    for width, height in ((1280, 900), (390, 844)):
        page.set_viewport_size({"width": width, "height": height})
        expect(page.get_by_role("button", name=re.compile("534 funds"))).to_be_visible()
        assert 0 <= page.evaluate(gap) <= 32, (width, page.evaluate(gap))
    # The website adds a 48px bar above the app and publishes its height.
    page.evaluate("""() => {
        document.documentElement.style.setProperty('--ma-bar', '48px');
        const bar = document.createElement('div');
        bar.style.height = '48px';
        document.body.prepend(bar);
    }""")
    assert 0 <= page.evaluate(gap) <= 32, page.evaluate(gap)
    assert page.evaluate("document.documentElement.scrollHeight - innerHeight") <= 0


def last_fund_removed(page: Page) -> None:
    """Removing the only fund starts afresh, the same as Clear all, and can be undone."""
    add(page, MID)
    tab(page, "Stocks")
    page.get_by_role("button", name="Download", exact=True).click()
    edit(page)
    page.get_by_role("button", name=f"Remove {MID}").click()
    expect(page.get_by_role("button", name="Undo")).to_be_visible()
    add(page, LARGE)
    expect(page.locator("#your-funds")).to_have_count(0)
    expect(page.get_by_role("region", name="Download")).to_have_count(0)
    expect(page.get_by_role("tab", name="Split")).to_have_attribute("aria-selected", "true")


def logo_keeps_funds(page: Page) -> None:
    pair(page)
    page.locator(".logo").click()
    page.get_by_role("button", name="Undo").click()
    expect(page.get_by_test_id("edit-funds")).to_contain_text("2 funds")


def wrong_unit(page: Page) -> None:
    """A full rupee amount typed while the unit says lakh gets a one-tap correction."""
    pair(page)
    edit(page)
    page.get_by_label(f"Unit for {MID}").select_option("lakh")
    value(page, MID).fill("2.5")
    fix = page.get_by_role("button", name=re.compile("Did you mean"))
    expect(fix).to_have_count(0)
    value(page, LARGE).fill("50000")
    expect(fix).to_have_text("Did you mean ₹50,000?")
    fix.click()
    expect(page.get_by_label(f"Unit for {LARGE}")).to_have_value("")
    expect(page.get_by_test_id("edit-funds")).to_contain_text("₹3,00,000")
    expect(fix).to_have_count(0)


def pdf_says_weighted(page: Page) -> None:
    pair(page)
    edit(page)
    value(page, MID).fill("2 lakh")
    value(page, LARGE).fill("3 lakh")
    page.get_by_role("button", name="Download", exact=True).click()
    page.get_by_label("Leave out my amounts").check()
    with page.expect_download() as saved:
        page.get_by_role("button", name="PDF summary").click()
    content = Path(saved.value.path()).read_bytes().decode("latin-1")
    assert "Weighted by the amount in each fund." in content
    assert "Rs " not in content


def two_fund_mirror(page: Page) -> None:
    add(page, "Parag Parikh Flexi Cap Fund")
    add(page, "HDFC Flexi Cap Fund")
    expect(page.get_by_test_id("answer")).to_have_text("30.7%")
    expect(page.get_by_test_id("verdict")).to_contain_text("12 stocks")
    first = page.locator(".mirror details").first
    expect(first.locator("summary")).to_contain_text("HDFC Bank")
    expect(first.locator(".mirror-weight")).to_have_text(["8.59%", "6.71%"])
    first.locator("summary").click()
    expect(first.get_by_role("link")).to_have_count(2)
    expect(first.get_by_role("link").first).to_have_attribute("href", re.compile("^https://"))
    first.locator("summary").click()
    shot(page, "side-by-side")


def standalone_nav(page: Page) -> None:
    expect(page.get_by_role("link", name="FundLens on GitHub")).to_be_visible()
    page.add_style_tag(content="[data-standalone-nav]{display:none!important}")
    expect(page.get_by_role("link", name="FundLens on GitHub")).to_have_count(0)
    expect(page.get_by_role("button", name="Data and method")).to_be_visible()


CHECKS: list[Callable[[Page], None]] = [
    two_fund_mirror, standalone_nav,
    start, split, split_slides, overlap, stock_opens, tabs_by_keyboard, search_all_funds, three_funds, amounts,
    paste, copy_for_ai, downloads, nothing_sent, one_fund_and_info, stock_failure, many_funds,
    stock_share, nuggets, motion, motion_off, amount_units, whats_in_other, footer_at_bottom,
    last_fund_removed, logo_keeps_funds, wrong_unit, pdf_says_weighted,
]


def main() -> int:
    global SAME_DAY, CLASSIFICATION_URL
    failures = 0
    with sync_playwright() as p:
        browser = p.chromium.launch()
        api = p.request.new_context()
        manifest = api.get(URL.rstrip("/") + "/data/runtime-manifest.json").json()
        api.dispose()
        assert manifest["asOf"] == "2026-11-30", "Use a pinned build for the November checks"
        SAME_DAY = manifest.get("classificationAsOf") == manifest["asOf"]
        CLASSIFICATION_URL = manifest["classificationUrl"]
        print("November classification", manifest.get("classificationAsOf"))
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
                many(page, 16, "1.5 lakh")
                page.wait_for_function("scrollY === 0")
                for view in ("Split", "Overlap", "Stocks", "Editing"):
                    if view == "Editing":
                        edit(page)
                    else:
                        tab(page, view)
                        expect(page.get_by_text(re.compile("^1 to 6 of"))).to_be_visible()
                    shot(page, f"{width}-{view.lower()}")
                    extra = page.evaluate("document.documentElement.scrollWidth - innerWidth")
                    small = page.evaluate("[...document.querySelectorAll('button,input,select')].filter(e => e.getBoundingClientRect().height < 43.5).map(e => e.getAttribute('aria-label') || e.textContent)")
                    assert extra <= 0, f"{view}: {extra}px sideways overflow"
                    assert not small, f"{view}: targets under 44px: {small}"
                row = page.locator(".funds li").first.bounding_box()
                remove = page.locator(".funds li").first.get_by_role("button").bounding_box()
                assert row and remove and remove["x"] > row["x"] + row["width"] / 2, "remove button wrapped"
                print("ok   width", width)
            except Exception as error:
                failures += 1
                print("FAIL width", width, str(error).strip().splitlines()[0][:220])
            page.close()
        browser.close()
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
