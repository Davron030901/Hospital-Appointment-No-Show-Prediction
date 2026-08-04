# No-Show Risk — dashboard

The screen a clinic front desk opens at the start of a shift: today's
schedule, ranked by how likely each appointment is to be missed, with a call
list they can actually work through.

## Quick start

```bash
cd frontend
npm install
npm run dev          # http://localhost:5173
```

It runs with **no backend**. The bundled fixture in `public/` is real model
output on held-out appointments, exported by
`backend/scripts/export_demo_schedule.py`, with dates shifted onto the
current week.

To run against the live API:

```bash
cp .env.example .env     # sets VITE_API_BASE_URL=/api
# start the backend on :8000, then
npm run dev              # Vite proxies /api → localhost:8000
```

The side rail says which mode you are in. `npm run build` → `dist/`.

## Tests

```bash
npm test          # 91 tests
npm run coverage  # 97%
```

Three things are pinned down, chosen because each fails silently otherwise:

- **Every tier keeps a colour, a glyph and a word.** Drop the glyph and the
  interface stops working for colour-blind staff with no visible breakage.
- **No raw feature name reaches a user.** Every factor the model can return
  has to come out as a sentence.
- **The snake_case contract with the API.** The client is the seam between
  the dashboard's camelCase world and the backend's field names; if those
  drift, every screen breaks at once and only at runtime.

Beyond those: the ribbon's coverage arithmetic and its empty and all-zero
edge cases; the schedule loader's match-by-reference behaviour (a batch
response reordered by the API must still land on the right appointments);
relative day labels pinned to a fixed clock; the detail drawer's Escape
handling and scroll restoration; and the error paths for an unreachable
service, a missing model, a 422 and a cold-starting host.

## Who it is for

Front-desk and scheduling staff — comfortable with everyday apps, not
technical, checking it between patients. Two contexts drove the layout: a
desktop at the desk at 8am, and a tablet carried around the clinic. Nothing
assumes an uninterrupted reading session.

## Design

**Palette — surgical theatre green.** Scrubs and drapes are green because it
is the optical complement of blood red, so it is the actual colour of the
clinical world, rather than the default healthcare sky-blue. The page sits on
a pale chart-paper green-grey; the rail is a deep theatre green.

**Type.** Archivo for headings (an institutional grotesque), Public Sans for
body copy (designed for public-service interfaces, so it holds up at small
sizes), IBM Plex Mono for every time, reference and percentage. Numbers set in
mono keep columns aligned and give the schedule the texture of a clinical
chart.

**The signature element — the triage ribbon.** Every appointment in the
current view is one slice, ordered by risk, tallest and darkest on the left.
That falling profile *is* the judgement call: how steeply risk drops, and
therefore how far down the list it is worth working. A handle sets how many
patients the desk can contact today, and the readout answers the question
staff actually have:

> Contacting the top **46** of **320** covers **58%** of the **47**
> appointments expected to be missed.

This is not decoration. The backend picks its operating threshold the same
way — by contact capacity rather than a fixed cut-off — so the handle exposes
the model's real decision instead of hiding it behind a constant.

Everything else is deliberately quiet: plain rules, one accent, no gradients,
no second bold idea competing with the ribbon.

**Motion.** One orchestrated entrance — the ribbon slices rise in a staggered
sweep on load — and nothing ambient. Fully suppressed under
`prefers-reduced-motion`.

## Screens

| Route | What it does |
|---|---|
| `/` | Ribbon, day stats, filters, the schedule, risk mix by day |
| `/check` | Score one hypothetical appointment and see what drives it |
| `/model` | How the ranking performs, and where it falls short |

Appointment detail opens in a right drawer on desktop (the list stays visible
behind it, so nobody loses their place) and a bottom sheet on mobile.

## Accessibility

- **Risk is never colour alone.** Every indicator carries a colour, a glyph
  (▲ ◆ ●) and a word. The list reads correctly in greyscale and for staff
  with colour vision deficiency.
- WCAG AA contrast throughout; visible keyboard focus on every control.
- The drawer traps Escape, restores scroll and is labelled as a dialog.
- Charts and the ribbon carry text alternatives describing the distribution.
- Skip link to main content; touch targets at least 40px on mobile.

## Responsive behaviour

| Width | Layout |
|---|---|
| ≥1024px | Side rail, table view, right drawer, inline filters |
| 640–1023px | Bottom tab bar, cards, bottom sheets |
| <640px | Single column, 2×2 stats, filters behind one button |

## Structure

```
src/
├── api/client.js          the ONLY module that knows where data comes from
├── lib/
│   ├── risk.js            tier vocabulary, plain-language factor phrasing
│   └── format.js          dates, times, percentages
├── components/
│   ├── TriageRibbon.jsx   the signature element
│   ├── AppointmentList.jsx   table + cards + the manual status log
│   ├── AppointmentDetail.jsx drawer / sheet
│   ├── FilterBar.jsx      inline on desktop, sheet on mobile
│   ├── DayStats.jsx       overview tiles + risk mix chart
│   ├── RiskBadge.jsx      badge, big score, inline meter
│   ├── States.jsx         loading, empty, no-results, error
│   └── AppShell.jsx       rail / tab bar / disclaimer
├── routes/                SchedulePage, CheckPage, ModelPage
└── styles/index.css       design tokens
```

Every screen calls `api/client.js`, so switching between the live API and the
fixtures changes nothing else. The fixture lives in `public/`, not the bundle
— it is data, not code, and inlining 428 kB of it tripled the JavaScript
every user downloads.

The small charts are hand-drawn SVG rather than a charting library: the
shapes are simple, and keeping them in-house means they inherit the palette
exactly and add no dependency to a prototype.

## What this screen does not do

Staff can log that they sent a reminder, called, or got a confirmation.
That log is local to the dashboard — nothing is sent to a patient, and no
appointment is cancelled, moved or deprioritised. The disclaimer is on every
screen, and the Model page states plainly where the ranking is weakest,
including that it flags far fewer older patients.

## Known gaps

- The contact log is component state; it resets on reload. A real deployment
  writes it to the scheduling system.
- The appointment list is unvirtualised — fine at a few hundred rows, needs
  windowing for a full network's schedule.
- JavaScript with plain modules. TypeScript is the obvious next step for a
  system this contract-driven; the client contract tests cover the seam in
  the meantime.
- Route-level rendering is untested — the suite covers components, the risk
  vocabulary, formatting and the API client, but not the three page
  compositions end to end.
