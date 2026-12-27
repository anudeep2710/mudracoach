"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Modal } from "@/components/AppShell";

export interface PaletteCommand {
  id: string;
  group: string;
  label: string;
  /** Extra words that find this entry. */
  keywords?: string;
  /** `lang` for a label in its own script. */
  lang?: string;
  /** Small text on the right, such as "Current". */
  note?: string;
  run: () => void;
}

/** Every word typed must appear somewhere in the entry. */
function matches(command: PaletteCommand, query: string): boolean {
  const text = `${command.group} ${command.label} ${command.keywords ?? ""}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

/** Jump anywhere from the keyboard. Focus stays in the search box; the arrow keys move the highlighted entry. */
export default function CommandPalette({ commands, onClose }: { commands: PaletteCommand[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const base = useId();
  const listRef = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => commands.filter((c) => matches(c, query.trim())), [commands, query]);
  const index = Math.min(active, shown.length - 1);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    // Not on `commands`: the screen behind re-renders often, and that must not pull the list back while it is scrolled.
  }, [index, query]);

  const choose = (command: PaletteCommand | undefined) => {
    if (!command) return;
    onClose();
    command.run();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    // Enter while an Indian-language keyboard is still composing a word belongs to the keyboard.
    if (event.nativeEvent.isComposing) return;
    const last = shown.length - 1;
    const to = { ArrowDown: index >= last ? 0 : index + 1, ArrowUp: index <= 0 ? last : index - 1, Home: 0, End: last }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      setActive(Math.max(0, to));
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(shown[index]);
    }
  };

  return (
    <Modal
      labelledBy={`${base}-title`}
      onClose={onClose}
      className="fixed inset-x-4 top-[12dvh] mx-auto mb-auto w-auto max-w-lg overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-float backdrop:bg-ink/40 sm:inset-x-0 sm:w-full"
    >
      <h2 id={`${base}-title`} className="sr-only">
        Search and jump
      </h2>
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <Search className="shrink-0 text-ink-3" />
        <input
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${base}-list`}
          aria-activedescendant={shown[index] ? `${base}-${shown[index].id}` : undefined}
          aria-autocomplete="list"
          aria-label="Search screens, movements and languages"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Search screens, movements and languages"
          className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-3 sm:text-sm"
        />
      </div>
      <div ref={listRef} id={`${base}-list`} role="listbox" aria-label="Results" className="max-h-[50dvh] overflow-y-auto overscroll-contain p-2">
        {shown.length === 0 && <p className="px-3 py-4 text-[13px] text-ink-2">Nothing matches that search.</p>}
        {shown.map((c, i) => (
          <React.Fragment key={c.id}>
            {(i === 0 || shown[i - 1].group !== c.group) && (
              <div role="presentation" className="px-3 pb-1 pt-3 text-xs text-ink-3">
                {c.group}
              </div>
            )}
            <div
              id={`${base}-${c.id}`}
              role="option"
              aria-selected={i === index}
              onClick={() => choose(c)}
              onMouseMove={() => i !== index && setActive(i)}
              className={`flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm text-ink ${
                i === index ? "bg-raised" : ""
              }`}
            >
              <span lang={c.lang} className="min-w-0 truncate">
                {c.label}
              </span>
              {c.note && <span className="meta shrink-0">{c.note}</span>}
            </div>
          </React.Fragment>
        ))}
      </div>
    </Modal>
  );
}
