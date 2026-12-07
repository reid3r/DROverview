# Design system

How DROverview looks, reads and behaves. Code source of truth: `src/ui/styles.css` (tokens and classes) and `src/ui/components.tsx`. Change tokens there, never inline colors in pages.

## 1. Principles (learned from the owner's feedback)

1. **Decisions and next actions first, not statistics.** Each screen has one main job and one primary button.
2. **Almost no explanatory text.** Labels and short detail lines only. Long helper paragraphs were removed after the owner called them "text barf". If something needs explaining, put it behind "How the recommendation works" or in Settings, Model and validation.
3. **Plain words, no jargon.** "Get recommendation", "What-if", "Typical result", "Chance it pays off". Never "solver runs", "Monte Carlo", "P10", "contribution margin" in the UI.
4. **No invented data.** Unknown shows as "Unknown", "Not answered" or "Enter amount", never as 0 or a made-up default.
5. **Editable values look editable** (bordered input boxes), and saving is immediate with an Undo toast for risky actions.
6. **The app looks like the firm.** Logo, Roboto, and the website's blue on white.

## 2. Tokens

**Ledger theme (Dec 2026, decision 25) overrides the table below** at the end of `src/ui/styles.css`: background #f6f4ee (warm paper), surface #fffefa, text #18212e (ink), secondary #444c5a, accent #1f3d63 (navy), green #2f6b4f only for "recommended", amber #8a5800 and red #a3322a only for warnings. Fonts IBM Plex Sans (UI) and Source Serif 4 (headings and the one-sentence answer, `.answer`). Corners 3 to 6 px, no shadows on cards. Charts: committed work gray, new work green, capacity as a black tick, tax season shaded. Decision trees: chosen path in ink, pruned branches thin with a double slash.

Previous tokens (kept for reference):

| Token | Light | Use |
| --- | --- | --- |
| `--bg`, `--surface` | #ffffff | Page and cards (white, like the firm website) |
| `--surface-2`, `--sidebar-bg` | #f8f9fb | Sidebar, table hover, review boxes |
| `--border` / `--border-strong` | #e4e7ec / #cdd2da | Dividers / input borders |
| `--text` / `--text-2` / `--text-3` | #111827 / #3f4654 / #5d6574 | Headings and body / secondary / muted |
| `--accent` | #1c67a4 | The firm website's blue: primary buttons, links, active nav, focus |
| `--brand-green` | #2f8a2f | Logo green: active nav marker only |
| `--success`, `--warning`, `--danger` (+ `-soft`) | | Meaning only (done, waiting, overdue), never decoration |

Dark theme redefines every token (`:root[data-theme="dark"]` and the system-dark media block). Theme options: Light (default), Dark, Auto, switched in the header and on the sign-in page. `tests/domain/contrast.test.ts` checks WCAG contrast for 17 text and background pairs in both themes: run it after any color change.

- **Type:** Roboto (Google Fonts) 400/500/700, body 15 px, tables 14 px, minimum 12 px for small caps labels. Page titles 24 px. Numbers use tabular figures (`.num`).
- **Shape:** 4 px corners on buttons and inputs (like the website), 8 px on cards, 12 px on the sign-in card. Cards have a 1 px border and no shadow in light mode.
- **Spacing:** 4 px grid (`--s1` to `--s8`); page padding 28 to 32 px; 16 px gutters on phones.

## 3. Components (`src/ui/components.tsx` unless noted)

| Component | Use |
| --- | --- |
| `EditableNumber` | Every editable number in tables and forms. Bordered box; click or Enter to edit, Enter saves, Escape cancels, inline validation. `allowEmpty` keeps unknown as null. Highlighted when a what-if differs from current data |
| `Drawer` | Right side panel for a client or task (full screen on phones). Escape closes; tabs go in `tabs` |
| `Seg` | Two to four mutually exclusive options (My work / Team, recommendation type) |
| `Callout` | Only for something that changes a decision: stale result, rule flag, error |
| `Empty` | Empty states: short title, optional action |
| `UsageBar` | Hours used vs available (grey committed, blue new) |
| `SortHeader` | Sortable table headers with `aria-sort` |
| `Toasts` | Confirmation after actions, with Undo where it makes sense; auto-hide |
| `Icon` | Inline stroke icons; always paired with text |
| `BrandMark` (`src/ui/Brand.tsx`) | Firm logo and name from `brand/`; neutral "DR" mark in the shared build |
| `ThemeToggle` (`src/ui/ThemeToggle.tsx`) | Light, Dark, Auto |
| `.kind` tags (CSS) | Today item types: Review (blue), Deadline (red), Intake (green), Unassigned and Waiting on client (amber) |
| `.status` dots (CSS) | Who acts next: client (amber), staff (blue), owner (blue ring), nobody (red) |

## 4. Layout patterns

- **Desktop shell:** sidebar with logo and up to six destinations (owner: Today, Clients, Work, Plan, Performance, plus Settings; staff: Today, Intake, Work), slim top bar with My work / Team, theme switch and account menu.
- **Lists:** dense tables with uppercase small headers, row click opens a drawer, numbers right-aligned.
- **Today:** grouped by due bucket (Overdue in red, Today, Next 5 working days, Later), each row = type tag, title, one short detail, relative due date.
- **Client portal:** mobile-first single column, 48 px buttons, "what we need from you" first, then step list and messages. Never shows fees or other clients.
- **Phones:** bottom tab bar replaces the sidebar; no horizontal page scrolling (checked in the browser test).

## 5. Copy rules

- Verb-first buttons that say what happens ("Send to owner", "Approve", "Send proposals to 9 prospects"). Never "OK" or "Submit".
- No em dashes. Short sentences. Digits with units ("8.4 h", "$4,200", "3 weeks").
- One name per thing: Prospect (before signing), Engagement, Step, Intake, What-if, Owner approval.
- Demo data is fictional, but do not label individual records "synthetic" or "fictional"; say it once where needed (sign-in demo accounts, Performance history).

## 6. Accessibility

Visible focus rings, labels on every input (including `aria-label` on table cells), status never by color alone, 44 px minimum touch targets in the portal, reduced-motion respected, semantic tables.
