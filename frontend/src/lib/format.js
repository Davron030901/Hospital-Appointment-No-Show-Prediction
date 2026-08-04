/** Display formatting. Kept in one place so dates read the same everywhere. */

const TIME = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const DAY = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
});

const LONG_DAY = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  day: "numeric",
  month: "long",
});

export const formatTime = (iso) => TIME.format(new Date(iso));
export const formatDay = (iso) => DAY.format(new Date(iso));
export const formatLongDay = (iso) => LONG_DAY.format(new Date(iso));

export const dayKey = (iso) => new Date(iso).toISOString().slice(0, 10);

export const percent = (value, digits = 0) => `${(value * 100).toFixed(digits)}%`;

/** "in 12 days" / "tomorrow" / "today", relative to now. */
export function relativeDay(iso) {
  const target = new Date(iso);
  target.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((target - today) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${Math.abs(days)} days ago`;
}

export const pluralise = (n, one, many) => `${n} ${n === 1 ? one : many}`;
