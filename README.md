# FundLens

**[Open FundLens](https://www.mananagarwal.in/ai-tinkering/fundlens/)** · [All apps](https://www.mananagarwal.in/apps/)

Find out which stocks your Indian mutual funds share and how much of your money is invested in each company. You can compare funds by name alone. Add current values to see your combined exposure in rupees.

## Try a two-fund comparison

1. Select the clipboard icon (**Paste a list**) and paste these two example funds and their illustrative current values. You can also search by fund name or fund house.
2. Check the matched names and amounts, then select **Add 2 funds**. Duplicate amounts for the same fund are added together.
3. **Split** shows your combined large, mid and small cap split, then each fund’s. **Overlap** shows how much the funds have in common. **Stocks** lists the companies; open one to see every fund that holds it and follow the links to the original disclosures.
4. **Download** saves a PDF summary, or a CSV file for Excel with every stock. You can leave your amounts out of both.

```tsv
Fund name	Current value
HDFC Mid Cap Fund	2 lakh
ICICI Prudential Large Cap Fund	3 lakh
```

In the 30 November 2026 edition, these funds share **9 stocks** with **4.6% overlap**. Newer disclosures can change the result. Changing just the amounts changes your portfolio exposure and leaves the overlap percentage unchanged.

With three or more funds, **Overlap** shows the closest pair first; select any other pair to switch. At a keyboard, use Ctrl+K or ⌘K to focus fund search, the arrow keys to move through matches and Enter to add a fund.

## What the numbers mean

- **Overlap** adds the smaller of the two net asset value (NAV) weights for each shared stock. Stocks are matched by ISIN, their security identifier. Two funds holding the same stock at 3% and 5% contribute 3 percentage points of overlap.
- **Portfolio exposure** multiplies each holding’s weight by the amount in its fund and adds the results across funds. The percentage uses the full portfolio value as the denominator. Enter a current value for every selected fund to enable this calculation. Until every fund has an amount, the combined market-cap split assumes equal amounts and says so; rupee figures stay hidden.
- **Market-cap mix** splits each fund across large, mid and small Indian companies, international holdings and other assets. Companies are ranked by market cap on the holdings date: the top 100 are large, 101 to 250 mid and the rest small. AMFI’s list uses a six-month average, so a fund’s own split can differ. Net payables can make the other-assets figure negative.
- **Stock coverage** includes domestic listed shares. Cash, debt, derivatives, overseas shares and separate arbitrage sleeves are excluded from stock overlap. A reviewed fund of funds holding one ETF uses the ETF’s portfolio weight multiplied by the underlying holdings for the same month.

## Data and privacy

Holdings update every month after the asset management companies’ disclosures pass validation. The date in the app is the portfolio date. A failed check or insufficient coverage leaves the previous verified month available. Disclosures are snapshots and cannot identify trades between reports.

Search terms, selections and amounts stay in browser memory and clear on reload. The app downloads a common holdings file, so the server does not receive a list of the funds you picked. **Copy for AI** creates a preview locally, with amounts excluded by default. **Download** makes its files in the browser; they include your amounts unless you tick **Leave out my amounts**. Nothing goes to an AI service unless you paste that text elsewhere. For a spreadsheet import, paste only fund names and values. Leave out personal identifiers and account numbers.

<details>
<summary>Coverage of the pinned November 2026 edition</summary>

This edition covers **534 scheme families**, **42 fund houses** and **32,335 stock positions**. Plans and options of a scheme share one family. The starting universe uses the 500 largest eligible domestic equity families by AMFI average assets for April–June 2026. It expands to include up to 20 eligible schemes from each of the top 30 fund houses and four additional verified schemes.

Only families with reconciled allocations and stock holdings from 30 November are included. The November workbook for 14 Mahindra Manulife schemes could not be verified. Sundaram Long Term Micro Cap Tax Advantage Fund Series III was absent from the fund house’s workbook. These 15 schemes were excluded. Large, mid and small sizes rank companies by market cap on 30 November 2026, not by AMFI’s list.

</details>

## Run locally

Use Node.js 22.13+ and npm. No account or API key is needed.

```sh
git clone https://github.com/manan0308/fundlens-app.git
cd fundlens-app
npm ci
npm run dev
```

Open the local URL printed by Vite. Development and production builds fetch the latest [public release manifest](https://www.mananagarwal.in/ai-tinkering/fundlens/data/runtime-manifest.json). On first use the build downloads the catalogue and stock holdings, verifies content hashes, dates, identities, counts and allocation totals, and caches the files in the ignored `.snapshot/` directory. Keep internet access available to check the latest release. This repository excludes raw workbooks, bulk data and investor portfolios.

## Test and deploy

```sh
npm run test:offline
npm test
npm run build
npm run preview
```

The offline tests cover local calculations and parsing. The full test suite verifies the pinned 30 November 2026 files against SHA-256 digests. Use `npm run build:pinned` to reproduce that edition. `tests/browser.py` checks the page itself in Chromium and needs Python Playwright; its header shows how to run it. The build includes TypeScript checks and generates third-party notices.

Serve only `dist/` on a static host. Use a trailing slash for a subdirectory such as `/fundlens/`. Allow revalidation of `index.html` and `data/runtime-manifest.json`, and enable gzip or Brotli for JSON. A self-hosted copy needs a fresh build or a matching set of verified data files to advance to a new month.

<details>
<summary>Optional CSV classification example</summary>

The Python helpers use Python 3.10+ and the standard library. These commands run the pipeline tests and process fictional holdings independently of the web app.

```sh
python3 -m unittest discover -s tests -p 'test_*.py'
python3 scripts/mf_exposure_pipeline.py \
  --holdings tests/fixtures/normalized-holdings.csv \
  --classification tests/fixtures/amfi-classification.csv \
  --classification-as-of 2026-06-30 \
  --classification-url https://example.org/sample.csv \
  --output work/example.json
```

</details>
