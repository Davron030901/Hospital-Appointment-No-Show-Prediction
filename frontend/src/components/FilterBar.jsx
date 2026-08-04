import { useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";

import { TIER_ORDER, tierOf } from "../lib/risk";
import { formatDay } from "../lib/format";

/**
 * Filters.
 *
 * On desktop everything is visible at once. Below `lg` the controls move into
 * a bottom sheet behind a single button, so the schedule itself keeps the
 * screen -- filters are a detour, not the main task.
 */
export function FilterBar({ filters, onChange, days, clinics, resultCount, onClear }) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const activeCount =
    (filters.tier !== "all" ? 1 : 0) +
    (filters.clinic !== "all" ? 1 : 0) +
    (filters.day !== "all" ? 1 : 0) +
    (filters.query ? 1 : 0);

  const controls = (
    <>
      <Field label="Day">
        <select
          value={filters.day}
          onChange={(event) => onChange({ ...filters, day: event.target.value })}
          className="w-full rounded-md border border-rule bg-surface px-2.5 py-2 text-sm"
        >
          <option value="all">All upcoming</option>
          {days.map((day) => (
            <option key={day} value={day}>
              {formatDay(day)}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Clinic">
        <select
          value={filters.clinic}
          onChange={(event) => onChange({ ...filters, clinic: event.target.value })}
          className="w-full rounded-md border border-rule bg-surface px-2.5 py-2 text-sm"
        >
          <option value="all">All clinics</option>
          {clinics.map((clinic) => (
            <option key={clinic} value={clinic}>
              {clinic}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Risk">
        <div className="flex gap-1.5">
          <TierChip
            value="all"
            current={filters.tier}
            onSelect={(tier) => onChange({ ...filters, tier })}
          >
            All
          </TierChip>
          {TIER_ORDER.map((tier) => (
            <TierChip
              key={tier}
              value={tier}
              current={filters.tier}
              onSelect={(next) => onChange({ ...filters, tier: next })}
            >
              <span aria-hidden="true" className="mr-1 text-[9px]">
                {tierOf(tier).glyph}
              </span>
              {tier}
            </TierChip>
          ))}
        </div>
      </Field>

      <Field label="Sort by">
        <select
          value={filters.sort}
          onChange={(event) => onChange({ ...filters, sort: event.target.value })}
          className="w-full rounded-md border border-rule bg-surface px-2.5 py-2 text-sm"
        >
          <option value="risk">Highest risk first</option>
          <option value="time">Appointment time</option>
        </select>
      </Field>
    </>
  );

  return (
    <div className="rounded-card border border-rule bg-surface p-3 sm:p-4">
      <div className="flex items-center gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Search by appointment or patient reference</span>
          <Search
            size={15}
            aria-hidden="true"
            className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-faint"
          />
          <input
            type="search"
            value={filters.query}
            onChange={(event) => onChange({ ...filters, query: event.target.value })}
            placeholder="Search reference, clinic or specialty"
            className="w-full rounded-md border border-rule bg-surface py-2 pr-3 pl-9 text-sm"
          />
        </label>

        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="flex min-h-10 items-center gap-2 rounded-md border border-rule px-3 text-sm font-medium lg:hidden"
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
          Filters
          {activeCount > 0 ? (
            <span className="tabular rounded-full bg-theatre px-1.5 text-[11px] text-paper">
              {activeCount}
            </span>
          ) : null}
        </button>
      </div>

      {/* Desktop: inline */}
      <div className="mt-3 hidden gap-4 lg:grid lg:grid-cols-4">{controls}</div>

      <div className="mt-3 flex items-center justify-between gap-3 border-t border-rule-soft pt-3">
        <p className="text-xs text-ink-soft">
          <span className="tabular font-medium text-ink">{resultCount}</span> shown
        </p>
        {activeCount > 0 ? (
          <button
            type="button"
            onClick={onClear}
            className="text-xs font-medium text-theatre underline underline-offset-2"
          >
            Clear filters
          </button>
        ) : null}
      </div>

      {/* Mobile: bottom sheet */}
      {sheetOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Close filters"
            onClick={() => setSheetOpen(false)}
            className="absolute inset-0 bg-ink/35"
          />
          <div className="animate-slide-up absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between">
              <h2 className="text-base">Filters</h2>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="rounded-md p-2 hover:bg-surface-sunk"
                aria-label="Close filters"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="mt-4 grid gap-4">{controls}</div>
            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              className="mt-6 min-h-11 w-full rounded-md bg-theatre text-sm font-medium text-paper"
            >
              Show {resultCount} appointments
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="eyebrow mb-1.5 block">{label}</span>
      {children}
    </label>
  );
}

function TierChip({ value, current, onSelect, children }) {
  const active = current === value;
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onSelect(value)}
      className={`min-h-9 flex-1 rounded-md border px-2 text-xs font-medium whitespace-nowrap ${
        active
          ? "border-theatre bg-theatre text-paper"
          : "border-rule bg-surface hover:bg-surface-sunk"
      }`}
    >
      {children}
    </button>
  );
}
