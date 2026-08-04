import { NavLink } from "react-router-dom";
import { Activity, CalendarRange, ShieldQuestion } from "lucide-react";

import { DISCLAIMER, MODE } from "../api/client";

const NAV = [
  { to: "/", label: "Schedule", hint: "Today's call list", icon: CalendarRange, end: true },
  { to: "/check", label: "Check", hint: "Score one appointment", icon: ShieldQuestion },
  { to: "/model", label: "Model", hint: "How it performs", icon: Activity },
];

/**
 * Layout shell.
 *
 * Desktop: a narrow rail on the left, because the schedule wants the full
 * width. Below 1024px the rail becomes a bottom tab bar, which is where a
 * thumb already is when staff are walking the corridor with a tablet.
 */
export function AppShell({ children }) {
  return (
    <div className="min-h-dvh lg:flex">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-theatre focus:px-3 focus:py-2 focus:text-paper"
      >
        Skip to content
      </a>

      <SideRail />

      <div className="flex min-w-0 flex-1 flex-col">
        <main id="main" className="flex-1 px-4 pt-5 pb-28 sm:px-6 lg:px-8 lg:pb-10">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>

        <footer className="hidden border-t border-rule px-8 py-4 lg:block">
          <p className="mx-auto max-w-6xl text-xs text-ink-faint">{DISCLAIMER}</p>
        </footer>
      </div>

      <TabBar />
    </div>
  );
}

function SideRail() {
  return (
    <nav
      aria-label="Sections"
      className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-rule bg-theatre px-3 py-5 text-paper lg:flex"
    >
      <div className="px-2">
        <p className="font-display text-[15px] leading-tight font-semibold">
          No-show triage
        </p>
        <p className="mt-0.5 text-xs text-theatre-light/70">Clinic operations</p>
      </div>

      <ul className="mt-7 space-y-1">
        {NAV.map(({ to, label, hint, icon: Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-start gap-3 rounded-md px-3 py-2.5 transition-colors ${
                  isActive
                    ? "bg-paper/12 text-paper"
                    : "text-theatre-light/80 hover:bg-paper/6 hover:text-paper"
                }`
              }
            >
              <Icon size={17} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>
                <span className="block text-sm font-medium">{label}</span>
                <span className="block text-[11px] text-theatre-light/60">{hint}</span>
              </span>
            </NavLink>
          </li>
        ))}
      </ul>

      <div className="mt-auto px-3">
        <ModeChip />
      </div>
    </nav>
  );
}

function TabBar() {
  return (
    <nav
      aria-label="Sections"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-theatre pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="flex">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex min-h-14 flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium ${
                  isActive ? "text-paper" : "text-theatre-light/65"
                }`
              }
            >
              <Icon size={19} aria-hidden="true" />
              {label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Says plainly whether the numbers on screen came from the live service. */
function ModeChip() {
  const live = MODE === "live";
  return (
    <p className="rounded-md border border-paper/15 px-2.5 py-2 text-[11px] leading-snug text-theatre-light/70">
      <span className="mb-0.5 block font-medium text-paper">
        {live ? "Live model" : "Demo data"}
      </span>
      {live
        ? "Scores come from the risk service."
        : "Real model output on past appointments, replayed onto this week."}
    </p>
  );
}
