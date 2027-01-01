import { Blend, ChartPie, LayoutGrid } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";

export type Tab = "split" | "overlap" | "stocks";
const TABS = [
  { key: "split", label: "Split", Icon: ChartPie },
  { key: "overlap", label: "Overlap", Icon: Blend },
  { key: "stocks", label: "Stocks", Icon: LayoutGrid },
] as const;

export default function Tabs({
  current,
  onChange,
  children,
}: {
  current: Tab;
  onChange: (tab: Tab) => void;
  children: ReactNode;
}) {
  const onKeyDown = (event: KeyboardEvent): void => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    // A tab can be focused without being selected (e.g. assistive navigation).
    const index = TABS.findIndex(({ key }) => document.activeElement?.id === `tab-${key}`);
    if (index < 0) return;
    const next = TABS[(index + step + TABS.length) % TABS.length].key;
    onChange(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  return (
    <div>
      <div className="tabs" role="tablist" aria-label="Views" onKeyDown={onKeyDown}>
        {TABS.map(({ key, label, Icon }) => (
          <button
            key={key}
            id={`tab-${key}`}
            role="tab"
            aria-selected={key === current}
            aria-controls="view"
            tabIndex={key === current ? 0 : -1}
            onClick={() => onChange(key)}
          >
            <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      <div id="view" className="view" role="tabpanel" aria-labelledby={`tab-${current}`}>
        {children}
      </div>
    </div>
  );
}
