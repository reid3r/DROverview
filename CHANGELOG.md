# Changelog

Newest first. Each entry: date, who, what changed for users, and why. Link the decision in `docs/DECISIONS.md` when there is one.

## 2026-12-07 · Dhiyanesh (Claude) · presentation visuals (Reid's requests)

- **Bar chart of the three rules.** Recommended $149,474 vs first come $125,777 vs highest value per hour $119,054, from the same solver runs and constraints. The detailed table is one click away.
- **How the plan was found.** Counts the possible combinations of the prospects still in play (77,760 in the demo), how many fit the team's hours (38,468, each checked one by one with an exact test), and how many branch-and-bound nodes the solver needed to prove the best (1, read from HiGHS's own log). A histogram of every fitting plan by value marks the recommended plan, the only one at the top, and where the two simple rules land. Why: shows the size of the choice and that the solver's answer is confirmed by brute force.
- **Extra hours chart.** Pick a person; the plan is re-solved with +5, +10, +20, +40, +60 and +80 hours. Solved points are dots; the dashed line between them is not solved. The cost line uses a new editable **cost of an extra hour** (overtime, contractor or hire), separate from each person's loaded cost; it is labeled Illustrative ($75 placeholder) until the firm enters its own figure. The table shows added contribution, extra labor cost, net and break-even cost per hour. Example: Marcus +20 h adds $1,274; at $75/h it costs $1,500 (net −$226), break-even $64/h.
- **Tests.** 7 new (combination counts by hand, Hall's condition, 80 random instances against the max-flow oracle, the demo best equals the solver's, solver node count, cost and break-even). Journey 47 of 47, including the whole workflow from intake to portal.

## 2026-12-06 · Dhiyanesh (Claude) · Reid's review: deadlines, Northgate, one demo date

- **Real step deadlines in the demo.** Patel owner approval, Okafor technical review and Greenleaf owner approval now have deadlines inside the 10 day window (days 2, 3 and 4). Each one binds: the step finishes exactly on its due day. Before, every deadline fell after the window, so the schedule never tested one. Blocks show "due Thu" on the day a step with a deadline finishes.
- **Honest deadline message.** The schedule says how many steps with a deadline meet it, or "No step has a deadline in these days". It no longer says "Every step meets its deadline" when there are none.
- **Staff advice on the plan.** When the plan includes a prospect that staff recommend declining (Northgate), a note says so, shows what it adds ($28,656) and the value without it ($120,818), with a one click "Leave out". The owner still decides (decision #14).
- **Tests.** 2 new demo checks: the three deadlines are met on their days, and an impossible deadline is reported 1 day late, never moved. 140 tests, journey 41 of 41.

## 2026-12-06 · Dhiyanesh (Claude) · plan comparisons and what-ifs

- **Both simple rules side by side.** The Plan screen now shows the recommendation next to first come, first served and highest value per hour first, on the same hours and rules: $149,474 (12 prospects) vs $125,777 (8) vs $119,054 (6). Why: the course feedback asked us to show what the optimization adds over a simple rule.
- **If things change.** Fourteen one-change checks, each solved again: extra hours for the busiest people (+1, +5, +10, +40 h, with their cost and the net), everyone with fewer hours, work taking longer, and fees after costs 20% lower or higher. It says what moves (added, dropped, new start month) and when committed work no longer fits. Why: a single dollars-per-hour figure would be wrong here; small additions often unlock nothing.
- **Hiring is labeled illustrative** until David confirms hire costs and demand.
- **Schedule does work as early as it can.** A tiny tie-break removes 1-minute slivers (one demo step had 0.02 h on a day). It never changes who does a step.
- **Tests.** 10 new (7 hand-solved what-if checks including a brute-force cross-check, 1 on the demo data, 2 on the schedule tie-break). Browser journey 41 of 41.

## 2026-12-06 · Dhiyanesh (Claude) · schedule redesign and audit

- **New schedule screen.** Week view (5 working days, previous and next week) or a day list, for the whole team or one person. Every block shows the full client name, the step, its hours and whether it starts, continues or finishes that day. Each person and day shows hours booked out of hours available, hours left and a thin bar. Days off and time off are shown differently from free days. Click a block to see that client's steps in order. Why: the old 10-column grid cut off names, scrolled sideways and hid what the work was.
- **Honest status.** The proposal says how many steps are not in it because they wait on a client or an earlier step, and that it covers ready work only. Past-due steps are flagged and never reported as on time. A repair proposal says deadlines are at risk.
- **No more 0 h blocks.** One tolerance for reported hours: under 0.0001 h is solver noise and becomes 0; real small amounts show in minutes.
- **Deadlines on weekends** map to the working day before; deadlines after the window are not enforced in the 10-day schedule.
- **Approval rules.** Only a current, valid proposal can be approved, once. Partial approval is labeled and asks for a new proposal. Opening a step from the schedule keeps you on the schedule.
- **Tests.** 13 new known-answer tests (edges and approval). The browser journey is updated for the 12-month plan ($149,474) and the new schedule, including no page-level sideways scroll on a phone.

## 2026-12-04 · Claude (fix plan from `05_Claude_Code_Prompt.md`)

> **Jenna and Rachel: the demo numbers changed.** Plan: $149,474 for all 12 prospects vs $125,777 first come (was $150,445 vs $135,735). Hiring: the chance of reaching last year + 20% is about 33% with the current team and 45% with a seasonal preparer (seasonal: +$828 a year on average; part-time −$11,472; full-time −$46,672). Update slides that quote the old figures.

- **Plan is now 12 months, month by month, with tax season.** Hours are per person per month. Feb to Apr carry most return work and longer weeks. Returning clients fill the season first. Why: a 6-week horizon could not see tax season, so it over-promised strategy work in February.
- **Strategy clients can start after tax season.** Each strategy prospect can start next month or in May (1% value cost a month waited). The answer says how many start later, and who is fully booked in which months.
- **One set of rules for every model.** Plan, day schedule and hiring simulation share one capacity function, the 15% buffer, the season calendar and "the owner does not prepare returns". All assumptions are in `src/domain/assumptions.ts` with a source; placeholders say "to confirm with David".
- **One overhead.** $40 an hour in Pricing, the seed assumptions and the Risk screen (was $25 in one place, $40 in another).
- **Hiring simulation rebuilt, monthly.** Same rules as the plan, three pools of hours (owner, preparers, admin), returning clients, new return clients by April, strategy clients who can wait until May. It answers "chance of reaching +20%" per option. The histogram fills in as the runs come back.
- **New Risk tab.** "Hire now, wait, or contract help" as a decision tree folded back with expected values, payoffs from the simulation. "How much time to hold back" with the newsvendor critical ratio Cu / (Cu + Co).
- **Export for Excel** on the plan, Hiring and Risk: inputs, results per prospect and per person per month, and every assumption with its source. On the shared claude.ai page it copies to the clipboard instead.
- **Ledger look.** Warm paper background, ink navy, IBM Plex Sans and Source Serif 4, no shadows, results stated as one sentence. Monthly hours chart with hover (hovering a prospect highlights its months).
- **Tests.** Brilliant Color now checks the course answer (stock 300; $7.5K, $11.7K, $12.5K) by newsvendor and by decision tree. New known-answer tests: capacity and month calendar, start-month choice, monthly simulation (hand check, analytic mean, seasonal cost), decision tree.

## 2026-12-04 · reid3r (Claude)

- **Handoff and delegation report** in `docs/HANDOFF_REPORT.md`: audit of what is built, every model's formulation, validation and weaknesses, remaining work, course alignment, and a recommended workstream for a teammate. Why: to coordinate the group's remaining work. No app changes.

## 2026-11-29 · reid3r (Claude)

- **Collaboration setup.** Added `PROJECT_CONTEXT.md`, `ROADMAP.md`, `CHANGELOG.md`, `DESIGN_SYSTEM.md`, `COLLABORATION.md`, a rewritten `CLAUDE.md`, the `npm run context` briefing, a pull request template and a GitHub Actions check. Why: a second collaborator joined, and both Claude instances need the repository as shared memory. `docs/STATUS.md` was folded into `ROADMAP.md` and this file.
- **Firm branding committed.** Logo and name in `brand/` after the repository was made private (decision 16); the logo also heads the README. It shows in the app when run from the repository. The private claude.ai page stays unbranded.
- **Removed "Chance they sign".** Prospects are valued at fee minus direct costs; Performance counts real proposal outcomes. Why: the chance was a guess with no history and reordered recommendations with false precision (decision 17). Demo plan is now $150,445 vs $135,735 first come.
- **Plainer app.** Intake shows only the firm's form questions, and advisor history became two reviewer checkboxes (it is not on the form). Prospects have no workflow; steps have no invented dates, only one target date per engagement. Labels such as "Get recommendation" and "What-if". Editable values look like input boxes. Fees resized for higher-wealth clients. Pricing suggests a value-based fixed fee (share of estimated client tax savings, never below cost). Plan tabs reduced to Which prospects, Pricing, Hiring.
- **Intake and approvals from the owner's follow-up answers.** Staff review intake and recommend, the owner approves; every deliverable ends in an owner approval step; the owner no longer prepares or reviews technically, so staff time now limits the demo plan (decision 13). Theme matched to the firm website (Roboto, blue #1C67A4, logo green).

## 2026-11-28 · reid3r (Claude)

- **Normal sign-in and lighter UI.** Email and password form (demo accounts behind a link), white light theme by default with Light, Dark and Auto, Today grouped by due date with a Decisions panel, most explanatory text removed. Why: the owner found the account list, dark default and long helper text confusing.
- **Individual accounts with My work and Team views.** Requested so each person sees their own tasks and can switch to the whole team (decision 9).
- **Private share build.** `npm run build:share` for the private claude.ai link; file exports hidden there because downloads are blocked.
- **First full app.** Today, Clients, Work, Plan (with pricing, screening, reserve, hiring), Performance, Settings and client portal on top of the validated models.
- **Validated models first.** Selection and schedule MILPs with HiGHS, pricing, decision tree, newsvendor and simulation, checked against known answers and an independent oracle before any UI.
