import { ChevronDown, Wallet, X } from "lucide-react";
import { useState } from "react";
import type { Selection } from "../lib/fundData";
import { validValue } from "../lib/fundSearch";
import AmountField, { plainRupees, splitAmount, type Unit } from "./AmountField";
import { amountOf, money, plural } from "./format";

const isBad = ({ value }: Selection): boolean =>
  value.trim() !== "" && validValue(value) === null;

function status(rows: Selection[], total: number): string {
  const bad = rows.filter(isBad).length;
  const blank = rows.filter((row) => !row.value.trim()).length;
  if (bad) return `${plural(bad, "amount")} to fix`;
  if (blank === rows.length) return "";
  if (blank) return `${plural(blank, "amount")} to add`;
  return money(total);
}

export function FundSummary({
  rows,
  total,
  open,
  onToggle,
}: {
  rows: Selection[];
  total: number;
  open: boolean;
  onToggle: () => void;
}) {
  const started = rows.some((row) => row.value.trim());
  return (
    <button
      className="summary"
      data-testid="edit-funds"
      aria-expanded={open}
      aria-controls="your-funds"
      onClick={onToggle}
    >
      <Wallet size={18} aria-hidden />
      <strong title={rows.length === 1 ? rows[0].fund.name : undefined}>
        {rows.length === 1 && !started ? rows[0].fund.name : plural(rows.length, "fund")}
      </strong>
      <span className="summary-status">{status(rows, total)}</span>
      <span className="summary-action">
        {open ? "Done" : started ? "Edit" : "Add amounts"}
        <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" />
      </span>
    </button>
  );
}

export default function FundList({
  rows,
  onValue,
  onRemove,
  onClear,
}: {
  rows: Selection[];
  onValue: (id: string, value: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}) {
  // A new amount starts in the unit used last, so a list in lakh stays in lakh.
  const [lastUnit, setLastUnit] = useState<Unit>(
    () => splitAmount(rows.findLast((row) => row.value.trim())?.value ?? "").unit,
  );
  return (
    <section id="your-funds" className="fund-box" aria-label="Your funds">
      <ul className="funds">
        {rows.map((row) => {
          const { fund, value } = row;
          const invalid = isBad(row);
          const plain = invalid ? null : plainRupees(value);
          return (
            <li key={fund.id}>
              <span className="fund-name">
                {fund.name}
                {!invalid && splitAmount(value).unit && (
                  <small data-testid="in-rupees">{money(amountOf(row))}</small>
                )}
              </span>
              <AmountField
                name={fund.name}
                value={value}
                startingUnit={lastUnit}
                invalid={invalid}
                describedBy={invalid ? `bad-${fund.id}` : undefined}
                onChange={(next) => onValue(fund.id, next)}
                onUnit={setLastUnit}
              />
              <button
                className="icon"
                aria-label={`Remove ${fund.name}`}
                onClick={() => onRemove(fund.id)}
              >
                <X size={18} strokeWidth={1.75} />
              </button>
              {plain !== null && (
                <button
                  className="link wide"
                  onClick={() => onValue(fund.id, String(plain))}
                >
                  Did you mean {money(plain)}?
                </button>
              )}
              {invalid && (
                <small className="wide" id={`bad-${fund.id}`}>
                  That isn’t an amount. Try 50000 or 5 lakh.
                </small>
              )}
            </li>
          );
        })}
      </ul>
      <button className="link" onClick={onClear}>
        Clear all
      </button>
    </section>
  );
}
