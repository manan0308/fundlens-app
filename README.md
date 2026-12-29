# FundLens

Compare Indian mutual funds by what they hold. Search for a scheme or paste a
list into **Bulk add**. The November 2026
edition covers **534 scheme families** from **42 fund houses** and
**32,335 domestic stock positions**.

## What can I see?

- See the large-, mid- and small-cap mix inside each fund. International holdings
  and other assets have their own buckets.
- Find common stocks and compare the percentage of each pair of funds that
  overlaps. Select a company to see how much each fund contributes.
- Enter the current value of each fund to calculate your combined exposure in
  rupees and percentages. Leave the amounts blank to compare funds side by side.
- Copy a table or a summary with source links. Amounts are excluded by default.

[Open FundLens](https://www.mananagarwal.in/ai-tinkering/fundlens/). Holdings update
every month after the AMC disclosures pass validation. The date shown in the
app is the portfolio date. If there is insufficient coverage or a failed check,
the last verified month stays available. These disclosures do not track trades
between reporting dates.

## Run locally

Use Node.js 22.13 or newer and npm. No account or API key is required.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. On the first run, the build downloads two JSON
files from the [public FundLens release](https://www.mananagarwal.in/ai-tinkering/fundlens/).
It checks their content hashes, dates, fund identities, counts and allocation
totals. The files are cached in the ignored `.snapshot/` directory. Future
builds reuse them while the digests match.

The development server and production build load the latest validated
release. Tests use the pinned 30 November 2026 files, verified with full
SHA-256 digests, so that the reference calculations remain reproducible.
Run `npm run build:pinned` to rebuild that edition.

## Try a comparison

In **Bulk add**, paste the tab-separated example below, choose **Review matches**,
then add both rows. These amounts are illustrative.

```tsv
Fund name	Current value
HDFC Mid Cap Fund	2 lakh
ICICI Prudential Large Cap Fund	3 lakh
```

With the November snapshot these funds share 9 stocks and have 4.60% overlap.
Changing the amounts changes your portfolio exposure. It leaves the pairwise
overlap unchanged.

## How it works

The catalogue groups plans and options into scheme families. Coverage starts
from the 500 largest eligible domestic equity scheme families ranked by AMFI
average assets for April–June 2026, expands to include up to 20 eligible
schemes in each of the top 30 fund houses, and retains four additional
verified schemes. Open a fund to follow its original AMC disclosure link.

The November edition includes only scheme families with both a reconciled allocation
and stock holdings dated 30 November. We could not verify the November workbook
for 14 Mahindra Manulife schemes. The Sundaram Long Term Micro Cap Tax
Advantage Fund Series III was absent from its fund house’s November workbook.
The app excludes all 15 schemes to keep comparisons in the same month.

Market cap buckets use June 2026 AMFI classifications or published fund
breakdowns. Stock comparisons use domestic listed shares matched by ISIN.
Cash, debt, derivatives, overseas shares and separate arbitrage sleeves stay
outside the stock comparison. A reviewed single-ETF fund of funds uses its
ETF weight multiplied by the same-month underlying holdings. A negative
“Other” value can arise from net payables.

- **Overlap** adds the smaller of the two NAV weights for each shared ISIN.
- **Portfolio exposure** adds each holding's weight times the amount in its
  fund, then divides by total portfolio value. Missing coverage remains in the
  denominator. Entering only some values does not trigger an equal-weight estimate.

## Privacy and data

The browser fetches one common stock file for every selection. Search terms,
selected IDs and amounts stay in memory and clear on reload. No investor database,
tracking script, AI API or broker connection is needed. **Copy to AI** creates
a local preview. You choose what to copy and where to paste it.

This repository contains the app, calculation code, normalized CSV processing
helpers and fictional fixtures. Raw disclosure workbooks, bulk datasets and
customer portfolios are excluded. The build uses the author's published
FundLens extracts, with original source references retained for inspection.

## Test and deploy

```sh
npm test
npm run build
npm run preview
```

The build runs TypeScript checks. Serve only `dist/` on a static host, at
the root or under a directory ending in a slash such as `/fundlens/`.
Keep `data/runtime-manifest.json` and `index.html` revalidatable. Enable gzip
or Brotli for JSON. Third-party notices are generated alongside the assets.

`npm run test:offline` runs the calculation and parsing tests without data
downloads. The optional CSV helpers use Python 3.10+ and its standard library.
The following example takes fictional holdings through the classification
and reconciliation step independently of the browser snapshot.

```sh
python3 -m unittest discover -s tests -p 'test_*.py'
python3 scripts/mf_exposure_pipeline.py \
  --holdings tests/fixtures/normalized-holdings.csv \
  --classification tests/fixtures/amfi-classification.csv \
  --classification-as-of 2026-06-30 \
  --classification-url https://example.org/sample.csv \
  --output work/example.json
```
