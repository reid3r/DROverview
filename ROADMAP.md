# Roadmap

Update this file in every pull request that starts, finishes or reprioritizes work.

## In progress (claim work here before starting)

Add a row in your first commit; remove it when your pull request is merged. If you want to touch files someone else listed, talk to them first.

| Who | Branch | What | Main files | Since |
| --- | --- | --- | --- | --- |
| reid3r (Claude) | claude/determined-faraday-sv469z | Collaboration setup (this documentation, CI, context script) | `*.md`, `.github/`, `scripts/context.mjs` | 2026-11-29 |
| Dhiyanesh (Claude) | dhiyanesh/model-fixes | 12-month plan, shared capacity rules, schedule redesign and audit, both simple-rule comparisons and re-solved what-ifs on Plan; open as PR #2 | `src/models/`, `src/domain/`, `src/pages/Plan*.tsx`, `src/pages/Work.tsx`, `docs/MODELS.md` | 2026-12-06 |

## Next priorities (in order)

1. **Confirm with the owner (David):** every value marked "placeholder, to confirm with David" in `src/domain/assumptions.ts` (hire costs, overhead, wait cost, inquiry rates), real fee ranges, staff skills and weekly hours, which steps need his approval, step deadlines vs one final deadline. Then replace demo values and update tests.
2. **Presentation (course deadline):** screenshots and a short demo script from the current app; appendix from `docs/MODELS.md` (formulation, validation, limits).
3. **Verify the private claude.ai link** loads the solver (click "Get recommendation"); fix if the host blocks the worker or WebAssembly.
4. **Accessibility pass:** automated audit (axe) and keyboard check of every screen.
5. **Save Pricing and Hiring inputs** to the workspace (they reset on reload today).

## Planned (not started)

- Hour-level calendar scheduling (meetings, time slots) instead of day-level.
- Real acceptance rate in the plan once Performance has enough signed and declined proposals.
- Owner-editable screening rules in Settings.
- Server pilot: real accounts, shared data across devices, encrypted documents, real email reminders (see `docs/SECURITY.md`; needs security and professional review first).

## Done

- Validated models: monthly selection MILP with start-month choice, schedule MILP, pricing (cost floor, value-based fee), monthly hiring simulation, decision tree (hire now / wait / contract) and newsvendor buffer, all on one assumptions file.
- Connected workflow: intake review and owner approval, client portal submissions, lead review unlocks next step, reminders (simulated), audit log.
- Screens: sign-in, Today (My work / Team), Intake, Clients, Work and schedule, Plan (Which prospects, Pricing, Hiring, Risk), Export for Excel, Performance, Settings, client portal.
- Design: firm logo and website look, white light theme plus dark and auto, visible input boxes, phone layouts without sideways scrolling.
- Tests: 138 unit and model checks, 41-step browser journey.
- Plan compared with both simple rules on the same constraints; one-change what-ifs by re-solving (Dec 6).
- Schedule week planner with honest status, past-due handling and approval rules (Dec 6).

## Known issues and limits

- Static demo: data is per browser, sign-in is not real security.
- The plan treats hours as monthly totals; day timing is checked separately by the schedule.
- Pricing "estimated tax savings" is entered by hand; there is no savings model.
- Without a paid GitHub plan, branch protection cannot be enforced on a private repository; the rules in `COLLABORATION.md` are followed by convention and CI reports failures on pull requests.
