# Status

_Last updated: November 2026 (initial build)._

## Done
- Validated models: selection MILP, schedule MILP, pricing, decision tree and criteria, newsvendor reserve, Monte Carlo hiring comparison (see MODELS.md).
- Domain: fictional seed (owner + 3 staff, 8 active engagements, 14 prospect options, 10 completed engagements for Performance), workflow state machine, reminders with cooldown/cap/idempotency, CSV import with preview, scenarios.
- App: sign-in per person; Today with My work / Team; Clients (table, drawer, quick add, import, bulk, export); Plan (optimizer, explanations, baseline, scenarios, approval) with Pricing, Screening, Reserve and Hiring views; Work (task list, schedule proposal and approval, task actions, review loop); client portal; Performance; Settings (team, templates with versions, assumptions, reminders, model and validation, audit log, data).
- Light and dark themes, phone layouts without horizontal scroll, reduced motion, keyboard-operable editable cells.

## Tests (run on this build)
- `npm run check`: 104 passed (models, domain workflow, accounts and views, CSV, WCAG contrast for 17 pairs in both themes).
- `npm run e2e` against `npm run preview`: 33 passed, 0 failed (now includes staff intake recommendation and owner approval). Covers sign-in, owner team view, plan run and known result ($30,572, +$925 vs first come), stale on edit, scenario isolation, apply plan, signing, client submission, no fees or other clients in the portal, cross-client denial, staff My work vs Team, lead review unlocks the next step, schedule proposal and approval, stale plan after changes, reset, all P1 views, no page errors.

## Changes after owner review (Nov 28)
- Normal email and password sign-in; demo accounts behind a small "Demo accounts" link.
- White light theme by default, with Light, Dark and Auto in the header.
- Today now groups items by due date (overdue, today, next 5 working days, later). Prospect decisions sit in a separate Decisions panel.
- Most explanatory text removed from screens; model details stay in Settings, then Model and validation.

## Changes after the owner's follow-up answers (Nov 29)
- Intake: prospects carry answers structured like the firm's intake questionnaire (demo answers fictional). Staff review the intake and recommend take on, decline or more information; the owner approves or sends it back. Approved recommendations set eligibility for the plan. Staff get an Intake page; the owner sees approvals under Decisions on Today and in the client drawer.
- Screening rule (owner): many CPAs or strategists in 3 years (threshold editable in data, default 3) plus past advice not implemented suggests decline; either alone flags owner review. Rules only flag; the owner decides.
- Approval: staff draft strategies and returns; every deliverable ends in an owner approval step. The owner's account no longer does preparation or technical review. In the demo, staff time (preparation) now limits the plan, matching the interview.
- Branding: firm logo and name in `brand/` (committed after the repository was made private); not included in the shared claude.ai page. Theme follows the firm website: white, Roboto, blue #1C67A4, logo green accent, 4 px buttons.
- Removed "synthetic" labels from client notes.

## Changes after review (Nov 29, second pass)
- Intake shows only questions from the firm's form. Advisor history is not on the form, so the staff reviewer ticks two boxes from the conversation (changed advisors often; did not act on earlier advice); both ticked flags the owner's rule.
- Prospects have no workflow tab; steps exist only once a client signs. Steps are numbered without invented dates; each engagement has one target date, which the scheduler and Today use.
- Plain wording: "Get recommendation", "Chance they sign", "Expected value", "What-if". Editable values look like input boxes.
- Fees resized for higher-wealth clients (still fictional, editable). Pricing now suggests a fixed fee from the client's estimated tax savings and your share, never below the cost floor. Not a contingent fee.
- Plan tabs reduced to Which prospects, Pricing, Hiring. The screening decision tree and newsvendor reserve models remain in `src/models` with tests but are no longer shown.

## Changes (Nov 29, third pass)
- Repository made private by the owner; firm logo and name committed in `brand/`.
- "Chance they sign" removed from the recommendation and the client drawer. Prospects are valued at fee minus direct costs. Performance now counts real proposal outcomes (signed, declined) and shows an acceptance rate after 5 decisions.

## Hosting
- Private share link (claude.ai artifact): built with `npm run build:share` from `dist-artifact/`. Private to the owner until shared from its Share menu with named people. File exports are hidden in this build because the host blocks downloads. Not yet verified in the hosted frame: that the solver worker and WebAssembly load there.
- GitHub Pages is not used: a Pages site is public even from a private repository on standard plans.

## Known gaps and next steps
1. Real authentication and shared server data (pilot; see SECURITY.md).
2. Calendar-level scheduling (time slots, meetings) and replanning on a time trigger.
3. Pricing and screening inputs are per-session and not yet saved to the workspace.
4. Pipeline conversion rates need real history.
5. Accessibility: automated axe audit not yet run; manual keyboard checks done on main flows.
6. Owner to confirm: skills per person, which steps need owner sign-off, eligibility rules, template steps and effort.
7. Presentation assets: screenshots and an appendix built from MODELS.md.
