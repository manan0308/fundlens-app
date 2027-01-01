import { ArrowUpRight } from "lucide-react";
import type { DataManifest, Fund } from "../lib/fundData";
import { longDate } from "./format";

const CLASSIFICATION_URL =
  "https://www.amfiindia.com/otherdata/categorisation-of-stocks";

export default function InfoPanel({
  funds,
  manifest,
  onClose,
}: {
  funds: Fund[];
  manifest: DataManifest;
  onClose: () => void;
}) {
  const houses = new Set(funds.map((fund) => fund.amc)).size;
  const classified = longDate(manifest.classificationAsOf ?? "2026-06-30");
  const sameDay = manifest.classificationAsOf === manifest.asOf;
  const source = manifest.classificationUrl ?? (sameDay ? undefined : CLASSIFICATION_URL);
  return (
    <section className="panel info" id="info" aria-label="How it works">
      <h2>How overlap works</h2>
      <p>
        For every stock two funds share, we take the smaller of the two weights
        and add them up. If one fund has 3% in a stock and the other has 5%,
        that adds 3%.
      </p>
      <h2>Where your money sits</h2>
      <p>
        Each fund’s amount is multiplied by its stock weights, then added up
        across funds. Until every fund has an amount, the combined split assumes
        the same amount in each fund, and no rupee figures are shown.
      </p>
      <h2>What’s covered</h2>
      <p>
        {funds.length} funds from {houses} fund houses, using their own
        disclosures for {longDate(manifest.asOf)}. Holdings update each month
        once the new disclosures are checked. Plans and options of one scheme
        count as one fund.
      </p>
      {manifest.asOf === "2026-11-30" && (
        <p>
          Left out this month: 14 Mahindra Manulife schemes and Sundaram Long
          Term Micro Cap Tax Advantage Fund Series III, because their November
          holdings couldn’t be verified.
        </p>
      )}
      <p>
        Stock lists include listed Indian shares only. Cash, debt, derivatives,
        separate arbitrage holdings, overseas and unlisted shares are left out.
        For a fund that holds a single ETF, we look through to the ETF’s own
        stocks.
      </p>
      <h2>Large, mid and small</h2>
      {sameDay ? (
        <p>
          We rank companies by market cap on {classified}, the same date as the
          holdings. The top 100 are large cap, 101 to 250 are mid cap, and the
          rest are small cap. This isn’t AMFI’s list, which uses a six-month
          average, so a fund’s own split can differ. Cash, bonds and futures
          stay in Other because they aren’t companies.
        </p>
      ) : (
        <p>
          Large cap is AMFI’s top 100 companies, mid cap is 101 to 250, and
          small cap is everything after. We use the {classified} list.
        </p>
      )}
      <h2>Your privacy</h2>
      <p>
        Everything is worked out in your browser. Your funds and amounts are
        never sent anywhere, and they clear when you reload. These are monthly
        snapshots, not live holdings or investment advice.
      </p>
      <div className="links">
        {source && <a
          className="link"
          href={source}
          target="_blank"
          rel="noreferrer"
        >
          {sameDay ? "Market cap source · " + new URL(source).hostname.replace(/^www\./, "") : "AMFI company list"}{" "}
          <ArrowUpRight size={15} strokeWidth={1.75} />
        </a>}
        <a
          className="link"
          href="https://www.amfiindia.com/aum-data/average-aum"
          target="_blank"
          rel="noreferrer"
        >
          AMFI fund sizes <ArrowUpRight size={15} strokeWidth={1.75} />
        </a>
        <button className="link" onClick={onClose}>
          Close
        </button>
      </div>
    </section>
  );
}
