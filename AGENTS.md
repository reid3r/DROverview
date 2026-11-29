# Instructions for coding agents (Claude, Codex, ChatGPT)

Read this, then `docs/STATUS.md`, `docs/ARCHITECTURE.md` and `docs/MODELS.md` before changing code.

## Hard rules
- **Private repository** (made private by the owner, Nov 2026). The firm's logo and name are committed in `brand/` with the owner's approval. Still never commit interview transcripts, course files, the private master spec, real client data, exact business metrics from the interview, credentials or personal emails; those stay in `private/` (git-ignored). Demo client data stays fictional. The shared claude.ai page is built without branding (`npm run build:share`).
- **Real math only.** Recommendations come from the models in `src/models`, never from an LLM or a heuristic presented as optimal. Report solver status honestly.
- **Validate first.** Any model change needs a known-answer test in `tests/models` (and the independent oracle where it applies) before it reaches the UI. Do not claim tests pass without running them.
- **Unknown is not zero.** Missing fees or efforts stay `null` and are excluded with a reason.
- **Recommendation is not approval.** Plans and schedules change real data only after explicit approval on live data; scenarios never change live data.
- **No real sends or uploads** in the demo. Messages are labeled simulated.
- Do not deploy, change repository visibility, or connect real services without the owner's approval.

## Layout
- `src/models`: pure math (LP builder, selection MILP, schedule MILP, pricing, decision tree, newsvendor, simulation). No UI or domain imports.
- `src/domain`: practice data types, seed data, workflow state machine, mapping from data to model inputs, Today list.
- `src/app`: store (demo persistence), solver worker and client, plan and schedule actions, app shell.
- `src/pages`, `src/ui`: screens, components and design tokens (`src/ui/styles.css`).
- `tests/models`, `tests/domain`: Vitest. `tests/e2e/journey.mjs`: browser journey.

## Commands
- `npm run check`: type check and all unit tests
- `npm run build && npm run preview`, then `npm run e2e`: browser journey
- `npm run dev`: local development

## Style
Plain English in product copy, verb-first buttons, no em dashes, digits with units, one name per thing. Follow the tokens in `src/ui/styles.css`; contrast is tested in both themes. Update `docs/STATUS.md` with what changed, what was tested and what remains.
