# CubanCFCronology — Style Guide

All visual styles for CubanCFCronology: color palette, themes, typography,
layout principles, component styling, and accessibility standards.

## Themes (light primary, dark alternative)

The site ships two themes controlled by a single mechanism: **CSS variable
swap on `<html>`**.

- **Light (default):** warm paper background, near-black ink text, dark-green
  accents (AA contrast on cream).
- **Dark (alternative):** the original "spaceship screen" palette — bright
  screen green on deep space black.

The header toggle (`#theme-toggle` in `BaseLayout.astro`) adds/removes the
`dark` class on `<html>` and persists the choice in `localStorage` under the
`theme` key. With no stored preference it follows `prefers-color-scheme`.

Tailwind 4 utilities compile to `var(--color-*)` references, so redefining the
palette variables under `html.dark` re-themes every component without touching
markup:

```css
@theme {
  /* light values (defaults) */
  --color-bone-50: #1c1c18; /* ink text */
  --color-space-900: #fdfbf5; /* paper background */
  --color-green-500: #15803d; /* dark-green accent */
}

html.dark {
  /* original dark palette restored */
  --color-bone-50: #fdfbf7; /* cream text */
  --color-space-900: #050504; /* deep space background */
  --color-green-500: #4ade80; /* screen green accent */
}
```

Naming note: `bone-*` tokens are consumed as **text** colors and `space-*`
tokens as **backgrounds** throughout the markup; each theme maps them to the
appropriate lightness for its surface.

## Color palette

### Light theme (default)

| Name              | Hex     | Usage                          |
| ----------------- | ------- | ------------------------------ |
| --color-bone-50   | #1c1c18 | Primary text (ink)             |
| --color-bone-100  | #2a2a24 | Strong secondary text          |
| --color-bone-200  | #e8e2d0 | Hover surfaces                 |
| --color-bone-300  | #4a4a40 | Muted text                     |
| --color-bone-400  | #6b6b5e | Low-emphasis text              |
| --color-green-400 | #15803d | Links, highlights              |
| --color-green-500 | #15803d | Primary actions, focus, accents|
| --color-green-600 | #166534 | Borders, dividers              |
| --color-green-700 | #14532d | Deepest green                  |
| --color-space-900 | #fdfbf5 | Page background (warm paper)   |
| --color-space-800 | #f6f1e3 | Panels, cards                  |

### Dark theme (`html.dark`)

| Name              | Hex     | Usage                          |
| ----------------- | ------- | ------------------------------ |
| --color-bone-50   | #fdfbf7 | Primary text (cream)           |
| --color-bone-100  | #f7f3e8 | Strong secondary text          |
| --color-bone-200  | #efe9d2 | Hover surfaces                 |
| --color-bone-300  | #e7dfc4 | Muted text                     |
| --color-bone-400  | #d6cd9c | Low-emphasis text              |
| --color-green-400 | #86efac | Links, highlights              |
| --color-green-500 | #4ade80 | Primary actions, focus, accents|
| --color-green-600 | #16a34a | Borders, dividers              |
| --color-green-700 | #15803d | Deepest green                  |
| --color-space-900 | #050504 | Page background (deep space)   |
| --color-space-800 | #0a0a08 | Panels, cards                  |

### Panel borders

| Name                 | Light   | Dark    | Usage         |
| -------------------- | ------- | ------- | ------------- |
| --color-panel-border | #15803d | #16a34a | Panel borders |

### Shadows

| Name                 | Usage                          |
| -------------------- | ------------------------------ |
| --shadow-glow        | Green glow shadow (tinted per theme) |
| --shadow-glow-strong | Stronger glow for hover states |

### Border radius

| Name        | Value | Usage       |
| ----------- | ----- | ----------- |
| --radius-sm | 0     | No rounding |
| --radius-md | 0     | No rounding |
| --radius-lg | 0     | No rounding |

All borders are straight (no rounded corners) per design decision.

## Typography

### Font stack

| Name           | Stack                                                                                       | Usage                         |
| -------------- | ------------------------------------------------------------------------------------------- | ----------------------------- |
| --font-sans    | ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif | Body copy                     |
| --font-display | 'KORAD', ui-sans-serif, system-ui, -apple-system, sans-serif                                | Headings and uppercase labels |
| --font-mono    | ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace         | Code, UI elements             |

KORAD.ttf is the official project font, loaded via @font-face from FONT/KORAD.ttf. System fallbacks ensure readability if the font fails to load.

**KORAD is uppercase-only** (50 glyphs: `A-Z`, digits and basic punctuation — no lowercase and no
Spanish accents). The `@font-face` rule therefore declares a `unicode-range` limited to the
glyphs the font actually contains, and the font is reserved for display text
(`h1`, `h2`, `h3`, `.font-display`, `.uppercase`) with `text-transform: uppercase`. Body copy
uses the system sans so that no word is split across two typefaces.

### Font usage

- Body: var(--font-sans) — system sans, consistent for lowercase and accented text
- UI components: var(--font-mono) — monospace for buttons, badges, timestamps
- Headings: var(--font-display) — KORAD, uppercase, large sizes
- Small text: var(--font-mono) — text-xs, uppercase, tracking-widest

### Base font size

`html { font-size: 1.3125rem }` raises the root size 25% above the 16px
browser default (≈21px), so all rem-based Tailwind sizes scale up together.
Body line-height is 1.6.

## Data visualization (TimelineChart)

`src/components/TimelineChart.astro` renders the interactive chronology with
**Chart.js v4 loaded from jsDelivr CDN** (no npm dependency; the registry is
unavailable in this environment). Guidelines:

- Bar chart of published works per year on a time scale (`unit: 'year'`).
- All chart colors reference the theme CSS variables
  (`var(--color-green-500)`, `var(--color-bone-200)`, …), so the chart picks
  up the active theme at render time.
- Tooltips show the year, the work count and the per-type breakdown.
- Known limitation: the canvas is rasterized once, so toggling the theme after
  load does not recolor an already-drawn chart (page reload or re-render is
  required). Tracked in `docs/TODO.md`.

## Layout

### Grid and spacing

- Max content width: max-w-7xl (1440px)
- Horizontal padding: px-6 (mobile), px-6 (desktop)
- Vertical padding: py-8 (sections)
- Component gap: gap-4 to gap-8 depending on context

### Panels

Panels use border-green-600/30 or border-green-600/50 with bg-space-800/50 background, p-4 to p-8 padding.

### Buttons

btn-ship class: px-6 py-3 text-green-500 bg-transparent border border-green-500 font-mono text-sm uppercase tracking-widest transition-all duration-200

### Navigation

- Primary nav: flex-row gap-8 font-mono text-sm md:flex
- Nav links: nav-link class with hover state hover:text-green-500
- Breadcrumbs: flex flex-wrap gap-2 text-sm text-bone-300

## Accessibility standards

| Standard         | Requirement                                            | Implementation                            |
| ---------------- | ------------------------------------------------------ | ----------------------------------------- |
| WCAG 2.1 AA      | Contrast 4.5:1 normal text                             | --color-bone-50 on --color-space-900      |
| WCAG 2.1 AA      | Contrast 3:1 large text                                | --color-bone-300 on --color-space-800     |
| Keyboard nav     | Visible focus indicators                               | focus:outline-none focus:border-green-500 |
| Semantic HTML    | One <h1> per page                                      | Enforced in all pages                     |
| Skip link        | Saltar al contenido                                    | First focusable element                   |
| Focus management | focus:not-sr-only focus:fixed focus:left-4 focus:top-4 | Skip link styling                         |

## Component naming

- Components: PascalCase with Spanish domain nouns (TarjetaAutor, TarjetaObra, LineaTiempo)
- Utilities: camelCase
- UI copy and CSS class intent: Spanish
- Identifiers, file names, code comments: English

## Colors in Spanish naming intent

- bone = hueso (off-white/cream)
- space = espacio (deep backgrounds)
- panel-border = borde de panel (green accent)
- shadow-glow = sombra de brillo verde (green glow)
