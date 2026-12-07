# Handover: DROverview (December 2026)

Planning app for DR Tax & Financial (JHU Business Analytics project). This zip is the full source code without `node_modules`. It has no git history; it was edited outside the repository.

## Run it

Needs Node.js 22 or newer (https://nodejs.org).

```bash
npm install
```
```bash
npm run dev
```
Open http://localhost:5173. To check everything (type check and all 115 tests):
```bash
npm run check
```
To build the single page for a private claude.ai link:
```bash
npm run build:share
```

## Where things are

| What | Where |
| --- | --- |
| Every firm-wide number, with its source | `src/domain/assumptions.ts` |
| Hours formula used by all models | `src/models/capacity.ts` |
| Which prospects to take on (solver) | `src/models/selection.ts`, `src/domain/planInputs.ts`, `src/pages/Plan.tsx` |
| Hiring simulation | `src/models/simulation.ts`, `src/domain/hiringInputs.ts`, `src/pages/PlanHiring.tsx` |
| Hire now / wait / contract tree, time to hold back | `src/domain/hiringTree.ts`, `src/models/decisionTree.ts`, `src/models/newsvendor.ts`, `src/pages/PlanRisk.tsx` |
| Export for Excel | `src/app/exportCsv.ts`, `src/app/exportPlan.ts` |
| Model write-ups (decisions, random variables, objective, constraints, tests) | `docs/MODELS.md` |
| What changed and why | `CHANGELOG.md` (top entry), `docs/DECISIONS.md` (20 to 25) |
| How to work on it with Claude | `CLAUDE.md`, `ROADMAP.md` |

## Demo numbers (changed in this update)

- Plan, 12 months: take on all 12 prospects for $149,474 vs $125,777 first come. Five strategy clients start in May. Marcus is fully booked February to April.
- Hiring: chance of reaching last year + 20% is 33% with the current team and 45% with any hire. Seasonal preparer +$828 a year on average; part-time −$11,472; full-time −$46,672.
- Risk: wait and see is best (+$7,375 a year); hold back about 64 h a month for new strategy work (the 15% buffer holds 69 h).

## Still open

1. Confirm every value marked "placeholder, to confirm with David" in `src/domain/assumptions.ts` (hire costs, overhead, wait cost, inquiry rates).
2. The browser journey test (`npm run e2e`) was not run on this update: it needs Playwright installed. Run `npm run build && npm run preview`, then `npm run e2e`.
3. Put this code back into the team's git repository on a new branch and open a pull request.
