"use client";

import { useState } from "react";
import { parseTags } from "@/lib/tags";

type Props = {
  id: string;
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions: string[];
  disabled?: boolean;
};

/** Tags as removable pills, with typeahead over existing tags. */
export function TagInput({ id, value, onChange, suggestions, disabled }: Props) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  // -1 means nothing highlighted, so Enter adds exactly what was typed.
  const [active, setActive] = useState(-1);

  const query = text.trim().toLowerCase();
  // Tags starting with the typed text come before tags that only contain it.
  const matches = suggestions
    .filter((t) => !value.includes(t) && t.includes(query))
    .sort((a, b) => Number(b.startsWith(query)) - Number(a.startsWith(query)))
    .slice(0, 8);
  const show = open && !disabled && query !== "" && matches.length > 0;

  const add = (raw: string) => {
    const tags = parseTags(raw);
    if (tags.length) onChange([...new Set([...value, ...tags])]);
    setText("");
    setActive(-1);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!matches.length) return;
      e.preventDefault();
      setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (a < 0 && step < 0 ? matches.length - 1 : (a + step + matches.length) % matches.length));
    } else if (e.key === "Enter" || e.key === ",") {
      // Enter in an empty box still submits the surrounding form.
      if (e.key === "Enter" && !text) return;
      e.preventDefault();
      add(show && active >= 0 ? matches[active] : text);
    } else if (e.key === "Tab" && show) {
      // Tab completes the highlighted or first suggestion and stays in the field.
      e.preventDefault();
      add(matches[Math.max(active, 0)]);
    } else if (e.key === "Escape") {
      setOpen(false);
      setActive(-1);
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div className="relative">
      <div className="input flex flex-wrap items-center gap-1.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
        {value.map((tag) => (
          <span key={tag} className="flex items-center gap-1 rounded-full border border-border bg-subtle py-0.5 pr-1 pl-2.5 text-xs">
            {tag}
            <button
              type="button"
              disabled={disabled}
              aria-label={`Remove tag ${tag}`}
              className="cursor-pointer rounded-full px-1 text-muted hover:text-fg"
              onClick={() => onChange(value.filter((t) => t !== tag))}
            >
              ✕
            </button>
          </span>
        ))}
        <input
          id={id}
          role="combobox"
          aria-expanded={show}
          aria-controls={`${id}-options`}
          aria-activedescendant={show && active >= 0 ? `${id}-option-${active}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          className="min-w-24 flex-1 bg-transparent outline-none"
          value={text}
          disabled={disabled}
          onKeyDown={onKeyDown}
          onChange={(e) => {
            const next = e.target.value;
            setOpen(true);
            // A pasted "a, b" becomes pills straight away.
            if (next.includes(",")) return add(next);
            setText(next);
            setActive(-1);
          }}
          // Keep what was typed if the user goes straight to the Upload button.
          onBlur={() => {
            add(text);
            setOpen(false);
          }}
        />
      </div>
      <ul
        id={`${id}-options`}
        role="listbox"
        aria-label="Existing tags"
        hidden={!show}
        className="card absolute z-10 mt-1 max-h-60 w-full overflow-y-auto py-1 text-sm shadow-lg"
      >
        {matches.map((tag, i) => (
          <li
            key={tag}
            id={`${id}-option-${i}`}
            role="option"
            aria-selected={i === active}
            className={`cursor-pointer px-3 py-1.5 ${i === active ? "bg-subtle" : ""}`}
            // Stops the input blurring before the click lands.
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setActive(i)}
            onClick={() => add(tag)}
          >
            {tag}
          </li>
        ))}
      </ul>
    </div>
  );
}
