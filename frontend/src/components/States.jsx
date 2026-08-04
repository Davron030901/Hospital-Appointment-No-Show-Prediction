import { AlertTriangle, CalendarX2, RotateCw, SearchX } from "lucide-react";

/**
 * Failure and emptiness are moments for direction, not mood.
 * Each state says what happened and what to do next.
 */

export function ErrorState({ error, onRetry }) {
  return (
    <div className="rounded-card border border-risk-high/25 bg-risk-high-soft/50 p-6">
      <div className="flex gap-3">
        <AlertTriangle
          size={20}
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-risk-high"
        />
        <div>
          <h2 className="text-base">{error?.message ?? "Something went wrong."}</h2>
          {error?.detail ? (
            <p className="mt-1 text-sm text-ink-soft">{error.detail}</p>
          ) : null}
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-4 inline-flex items-center gap-2 rounded-md bg-theatre px-3 py-2 text-sm font-medium text-paper hover:bg-theatre-deep"
            >
              <RotateCw size={14} aria-hidden="true" />
              Try again
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function NoResults({ onClear }) {
  return (
    <div className="rounded-card border border-rule bg-surface px-6 py-14 text-center">
      <SearchX size={22} aria-hidden="true" className="mx-auto text-ink-faint" />
      <h2 className="mt-3 text-base">No appointments match these filters</h2>
      <p className="mx-auto mt-1 max-w-sm text-sm text-ink-soft">
        Widen the date range or clear a filter to see more of the schedule.
      </p>
      <button
        type="button"
        onClick={onClear}
        className="mt-4 rounded-md border border-rule px-3 py-2 text-sm font-medium hover:bg-surface-sunk"
      >
        Clear all filters
      </button>
    </div>
  );
}

export function EmptySchedule() {
  return (
    <div className="rounded-card border border-rule bg-surface px-6 py-14 text-center">
      <CalendarX2 size={22} aria-hidden="true" className="mx-auto text-ink-faint" />
      <h2 className="mt-3 text-base">Nothing scheduled yet</h2>
      <p className="mx-auto mt-1 max-w-sm text-sm text-ink-soft">
        Once appointments are booked they appear here, ranked by how likely
        they are to be missed.
      </p>
    </div>
  );
}

export function ScheduleSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading the schedule</span>
      <div className="skeleton h-56 rounded-card" />
      <div className="skeleton h-12 rounded-card" />
      <div className="space-y-px overflow-hidden rounded-card">
        {Array.from({ length: 7 }).map((_, index) => (
          <div key={index} className="skeleton h-16" />
        ))}
      </div>
    </div>
  );
}

export function InlineSkeleton({ className = "h-5 w-24" }) {
  return <span className={`skeleton block rounded ${className}`} aria-hidden="true" />;
}
