import { useState } from "react";
import { validValue } from "../lib/fundSearch";

export type Unit = "" | "thousand" | "lakh" | "crore";
const UNITS: { unit: Unit; label: string }[] = [
  { unit: "", label: "rupees" },
  { unit: "thousand", label: "thousand" },
  { unit: "lakh", label: "lakh" },
  { unit: "crore", label: "crore" },
];
const HAS_LETTERS = /[a-z]/i;

/** "2.5 cr" becomes 2.5 and crore. Text without a unit is kept as it is, in rupees. */
export function splitAmount(value: string): { text: string; unit: Unit } {
  const match = value.match(/^(.*\d\.?)\s*(k|thousand|l|lac|lakh|cr|crore)s?\.?\s*$/i);
  if (!match) return { text: value.trim(), unit: "" };
  const first = match[2][0].toLowerCase();
  const unit = first === "l" ? "lakh" : first === "c" ? "crore" : "thousand";
  return { text: match[1].trim(), unit };
}

/** The plain rupee amount, when it looks typed in full while a larger unit was picked. */
export function plainRupees(value: string): number | null {
  const { text, unit } = splitAmount(value);
  const amount = unit ? validValue(text) : null;
  return amount !== null && amount >= 1000 ? amount : null;
}

const join = (text: string, unit: Unit): string =>
  !text.trim() || !unit || HAS_LETTERS.test(text) ? text : `${text.trim()} ${unit}`;

type Draft = { text: string; unit: Unit | null; value: string };
const draftFrom = (value: string): Draft =>
  value.trim() ? { ...splitAmount(value), value } : { text: "", unit: null, value };

export default function AmountField({
  name,
  value,
  startingUnit,
  invalid,
  describedBy,
  onChange,
  onUnit,
}: {
  name: string;
  value: string;
  startingUnit: Unit;
  invalid: boolean;
  describedBy: string | undefined;
  onChange: (value: string) => void;
  onUnit: (unit: Unit) => void;
}) {
  const [draft, setDraft] = useState(() => draftFrom(value));
  // A paste or undo changed the amount from outside this field.
  if (value !== draft.value) setDraft(draftFrom(value));
  const unit = draft.unit ?? startingUnit;

  const update = (text: string, next: Unit): void => {
    const joined = join(text, next);
    setDraft({ text, unit: next, value: joined });
    if (joined !== value) onChange(joined);
  };
  const tidy = (): { text: string; unit: Unit } =>
    HAS_LETTERS.test(draft.text) ? splitAmount(draft.text) : { text: draft.text, unit };

  return (
    <div className="amount">
      <label>
        <span aria-hidden="true">₹</span>
        <input
          aria-label={`Current value for ${name}`}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          autoComplete="off"
          inputMode="decimal"
          maxLength={40}
          placeholder="Amount"
          value={draft.text}
          onChange={(event) => update(event.target.value, unit)}
          onBlur={() => {
            if (!draft.text.trim()) return;
            const clean = tidy();
            update(clean.text, clean.unit);
            if (clean.unit) onUnit(clean.unit);
          }}
        />
      </label>
      <select
        aria-label={`Unit for ${name}`}
        value={unit}
        onChange={(event) => {
          const next = UNITS.find((option) => option.unit === event.target.value)?.unit ?? "";
          update(tidy().text, next);
          onUnit(next);
        }}
      >
        {UNITS.map((option) => (
          <option key={option.unit} value={option.unit}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
