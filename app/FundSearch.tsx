import { Check, Plus, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import type { Fund, Selection } from "../lib/fundData";
import Monogram from "./Monogram";
import { searchFunds } from "../lib/fundSearch";

const LIMIT = 80;

export default function FundSearch({
  funds,
  selected,
  onAdd,
}: {
  funds: Fund[];
  selected: Selection[];
  onAdd: (fund: Fund) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const matches = useMemo(() => searchFunds(funds, query), [funds, query]);
  const visible = matches.slice(0, LIMIT);

  const choose = (fund: Fund): void => {
    onAdd(fund);
    setQuery("");
    setOpen(false);
    setActive(0);
    // Dismiss the software keyboard after a choice so the answer is visible.
    if (window.matchMedia("(pointer: coarse)").matches) input.current?.blur();
  };

  useEffect(() => {
    const shortcut = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key === "k") {
        event.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);

  useEffect(() => {
    // Scroll only the options, never the page behind them.
    const box = list.current;
    const option = box?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (!open || !box || !option) return;
    const bounds = box.getBoundingClientRect();
    const item = option.getBoundingClientRect();
    if (item.top < bounds.top) box.scrollTop -= bounds.top - item.top;
    else if (item.bottom > bounds.bottom)
      box.scrollTop += item.bottom - bounds.bottom;
  }, [active, open]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      if (open)
        setActive((n) => Math.max(0, Math.min(visible.length - 1, n + step)));
      else {
        setOpen(true);
        setActive(0);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (
      event.key === "Enter" &&
      !event.nativeEvent.isComposing &&
      open &&
      visible[active]
    ) {
      event.preventDefault();
      choose(visible[active]);
    }
  };

  return (
    <div
      className="search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Search size={20} strokeWidth={1.75} aria-hidden="true" />
      <input
        ref={input}
        role="combobox"
        aria-label="Search funds"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={
          open && visible[active] ? `${id}-${active}` : undefined
        }
        autoComplete="off"
        enterKeyHint="search"
        spellCheck={false}
        maxLength={200}
        placeholder={selected.length ? "Add another fund" : "Search by fund or fund house"}
        value={query}
        onClick={() => setOpen(!!query || !!selected.length)}
        onFocus={() => setOpen(!!query || !!selected.length)}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {!query && !open && !selected.length && <kbd aria-hidden="true">{/Mac/.test(navigator.platform) ? "⌘" : "Ctrl"} K</kbd>}
      {open && funds.length > 0 && (
        <div className="results">
          <div ref={list} id={id} role="listbox" aria-label="Matching funds">
            {visible.map((fund, index) => (
              // Keyboard choices are handled by the combobox input.
              <div
                key={fund.id}
                id={`${id}-${index}`}
                data-index={index}
                role="option"
                aria-selected={index === active}
                className="option"
                // Keep focus through the click even on devices emitting only mouse events.
                onPointerDown={(event) => event.preventDefault()}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(fund)}
              >
                <Monogram fund={fund} />
                <span>
                  <strong>{fund.name}</strong>
                  <small>{fund.category}</small>
                </span>
                {selected.some((row) => row.fund.id === fund.id) ? (
                  <Check size={18} strokeWidth={1.75} aria-label="Added" />
                ) : (
                  <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
                )}
              </div>
            ))}
          </div>
          {!visible.length && (
            <p>
              No fund matches. Try “HDFC flexicap” or the full scheme name.
              Overseas funds aren’t covered.
            </p>
          )}
          {matches.length > LIMIT && (
            <p>
              Showing {LIMIT} of {matches.length}. Type to narrow the list.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
