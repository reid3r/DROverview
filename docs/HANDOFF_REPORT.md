# DROverview: project handoff and delegation report

Prepared 2026-12-03 from a direct inspection of the repository `reid3r/DROverview` (private), its tests, documentation and the development history. Everything described as "built" was checked in the code; planned items are labeled as planned.

**Project:** Johns Hopkins Carey Business School, Business Analytics group project (20% of grade). Client: DR Tax & Financial Advisors, LLC (Baltimore CPA firm; owner is a CPA and the course instructor). Deliverable: a decision tool (web app) the owner could use, plus a 10 to 12 minute presentation graded 25% each on thoroughness, choice of methodology, clarity and style. At least one of optimization, risk modeling or Monte Carlo simulation is required.

**Repository state at time of writing**

| Item | Status |
| --- | --- |
| `main` | Exists (commit `d7556be`): the full working app |
| Open pull request | #1 "Shared project memory, collaboration workflow and CI" (branch `claude/determined-faraday-sv469z`, 2 commits ahead of `main`). **GitHub Actions CI ran and passed.** Not merged yet |
| Default branch on GitHub | Still `claude/determined-faraday-sv469z`; should be switched to `main` after merging #1 |
| Tests | `npm run check`: 104 unit/model/domain tests pass. Browser journey (`tests/e2e/journey.mjs`): 33 checks pass locally and in CI |
| Codebase | About 9,400 lines of TypeScript/React plus tests |

---

## 1. Current implementation

### 1.1 Architecture in one paragraph

Static single-page app: React 19 + TypeScript, built with Vite. All data lives in the visitor's browser (`localStorage`, `src/app/store.ts`, schema version 5). The optimization solver is HiGHS (open source, MIT) compiled to WebAssembly, run in a Web Worker (`src/app/solver.worker.ts`). Pure math lives in `src/models` (no UI imports), business data and workflow in `src/domain`, screens in `src/pages`. The only bridge from business data to the math is `src/domain/planInputs.ts`.

### 1.2 Feature status

Legend: **Functional** = works end to end and is covered by tests. **Partial** = works, but with real limitations listed. **Placeholder/demo-only** = works only with fictional data or simulated behavior. **Hidden** = built and tested but not reachable in the UI. **Not started.**

| Feature | Status | Where | Notes |
| --- | --- | --- | --- |
| Sign-in (email + password per person) | Functional, **demo-only security** | `src/pages/SignIn.tsx`, `src/domain/accounts.ts` | Password `demo` checked in the browser. Not real authentication |
| Roles: owner, staff, client | Functional | `src/domain/workflow.ts` | Permission checks are enforced in domain functions (staff cannot complete others' tasks; only lead/owner reviews submissions; clients see only their portal). Enforced client-side only |
| Today page (My work / Team) | Functional | `src/domain/today.ts`, `src/pages/Today.tsx` | Items grouped by due bucket (Overdue, Today, Next 5 working days, Later); owner decisions in a side panel |
| Intake review (staff recommend, owner approves) | Functional, demo data | `src/pages/Intake.tsx`, `src/domain/screening.ts` | Intake answers mirror the firm's questionnaire (fictional answers). Two reviewer checkboxes implement the owner's screening rule |
| Clients (prospects, active, archived) | Functional | `src/pages/Clients.tsx` | Quick add, CSV import with preview, bulk stage changes, side drawer with economics, intake, steps, history |
| Engagement workflow (task state machine) | Functional | `src/domain/workflow.ts` | Templates, dependencies, client requests, review/accept/return, reminders (simulated), audit log |
| Client portal | Functional, **simulated sends and uploads** | `src/pages/Portal.tsx` | "Upload" picks a named sample file; emails are logged as simulated |
| Plan: Which prospects (selection optimizer) | Functional | `src/pages/Plan.tsx`, `src/models/selection.ts` | Real MILP, baseline comparison, explanations, what-ifs, approval moves prospects to "proposal" |
| Work: task list and day schedule (schedule optimizer) | Functional | `src/pages/Work.tsx`, `src/models/schedule.ts` | Proposal plus selective approval |
| Plan: Pricing | Partial | `src/pages/PlanPricing.tsx`, `src/models/pricing.ts` | Cost floor and value-based fee work; inputs are not saved and are not tied to workspace assumptions |
| Plan: Hiring (Monte Carlo) | Partial | `src/pages/PlanHiring.tsx`, `src/models/simulation.ts` | Works; inputs not saved; simplified model (see §2.5) |
| Screening decision tree | **Hidden** | `src/models/decisionTree.ts`, `src/pages/PlanScreening.tsx` | Tested, removed from navigation after owner feedback |
| Capacity reserve (newsvendor) | **Hidden** | `src/models/newsvendor.ts`, `src/pages/PlanReserve.tsx` | Tested, removed from navigation |
| Performance (estimate vs actual, waiting time, proposal outcomes) | Placeholder/demo-only | `src/pages/Performance.tsx` | Descriptive statistics over **fictional** completed engagements. Proposal acceptance counted from the audit log (empty in the demo) |
| Settings (team, templates, assumptions, reminders, model doc, audit, data reset) | Functional | `src/pages/Settings.tsx` | Templates versioned on edit |
| Branding (logo, firm website look) | Functional | `brand/`, `src/ui/Brand.tsx` | Shown locally; deliberately excluded from the shared claude.ai page |
| Light/dark theme, phone layouts | Functional | `src/ui/styles.css` | WCAG contrast unit-tested; no horizontal scroll at phone width (browser test) |
| Forecasting | **Not started** | | No demand or workload forecast anywhere |
| Real database, server, real authentication | **Not started** | | Documented as a future pilot (`docs/SECURITY.md`) |
| Real email/SMS, real document storage | **Not started** | | |
| Excel replication of any model | **Not started** | | Nothing in the repository |
| Presentation deck | **Not started** in the repository | | |

### 1.3 How the experiences connect (the actual data flow)

1. A prospect enters (quick add, CSV import, or seed). Staff open **Intake**, read the questionnaire answers, tick the two screening boxes, and recommend take on / more info / decline.
2. The owner approves on **Today** or in the client drawer. Approval sets the prospect's eligibility, which the optimizer reads.
3. On **Plan → Which prospects**, the owner clicks "Get recommendation": `planInputs.ts` builds people's net hours and each engagement's hours by skill (from its template), the worker solves the selection MILP, and the result is stored with a hash of its inputs (any later edit marks it stale).
4. The owner approves recommended prospects → stage "proposal". In the client drawer, "Client signed" → stage "active": steps open, first client requests appear in that client's **portal**, and a welcome message is logged (simulated).
5. The client submits in the portal → the step goes to "in review" for the engagement lead (Today). Accepting unlocks the next step; returning sends a note back to the client.
6. On **Work → Schedule**, the owner proposes a day schedule (schedule MILP over ready staff steps) and approves assignments selectively.
7. Completed steps record actual time → **Performance** compares estimates and waiting time.

Pricing and Hiring are **not connected** to this flow except that Pricing reads a prospect's hours and Hiring reads staff weekly hours. Neither writes back (Pricing has a "Use suggested fee" button that does update the fee).

### 1.4 Deployment and database

- **No database and no server.** Each browser holds its own copy of the workspace in `localStorage`. Two people do not see each other's changes. "Reset demo data" restores the fictional seed.
- **Hosting:** a private claude.ai page (unbranded build from `npm run build:share`; last published from code equivalent to `main`). It is private to the repository owner until shared via its Share menu. **Not verified:** that the solver Web Worker and WebAssembly actually load inside that host; someone must click "Get recommendation" on it.
- **No public deployment.** GitHub Pages is not used (the repository is private; Pages from a private repo needs a paid plan).
- **Local run:** `npm install`, `npm run dev`, sign in with `avery@demofirm.example` / `demo`.
- **CI:** `.github/workflows/ci.yml` runs type check, unit tests, build and the browser journey on every pull request. First run on PR #1: passed.

---

## 2. Analytical models

Summary by technique:

| Technique (course module) | Implemented | In the UI | Validated |
| --- | --- | --- | --- |
| Optimization: engagement selection MILP (multi-resource knapsack with qualifications) | Yes | Yes | Yes, strongly (known answers + independent oracle) |
| Optimization: day schedule MILP (assignment + timing) | Yes | Yes | Partially (constraint checker, small known answers; optimality not independently verified) |
| Monte Carlo simulation (hiring) | Yes | Yes | Partially (reproducibility and sanity properties; no independent replication; distributions not justified with data) |
| Decision tree / decision criteria (risk modeling) | Yes | **No (hidden)** | Yes (course examples reproduced) |
| Newsvendor (risk modeling) | Yes | **No (hidden)** | Yes (spec fixture and brute force) |
| Pricing analysis (cost floor, value-based fee) | Yes | Yes | Yes for arithmetic; assumptions not researched |
| Forecasting | **No** | No | n/a |
| Descriptive analytics (Performance) | Yes | Yes | On fictional data only |

### 2.1 Engagement selection (optimization) — `src/models/selection.ts`

**Decision:** which prospective engagements to take on in the planning period, given each person's skills and available hours, without breaking current commitments.

**Formulation (as implemented):**
- Sets: engagements i (active commitments and optional prospects), skills s, people (resources) r.
- Decision variables: `x_i ∈ {0,1}` take on prospect i; `z_isr ≥ 0` hours of skill s for engagement i done by person r.
- Objective: maximize `Σ_i v_i x_i` over optional prospects, where `v_i = fee_i − directCost_i`. Option: subtract loaded labor `Σ c_r z_isr` (off by default).
- Constraints:
  - `Σ_{r qualified for s} z_isr = a_is x_i` (skill hours go only to qualified people)
  - `Σ_{i,s} z_isr ≤ H_r` (nobody over their net hours)
  - `x_i = 1` for active engagements and owner-required prospects; `x_i = 0` for ineligible, excluded, or unstaffable ones
  - `Σ_{i∈g} x_i ≤ 1` per offer group (mutually exclusive variants)
- Net hours: `H_r = (weeklyHours × weeks − timeOff) × productiveShare × (1 − reserveShare)`; demo defaults: 3 weeks, 15% reserve (`src/domain/planInputs.ts → capacityLines`).
- Engagement hours `a_is`: remaining staff minutes of non-done template steps, grouped by skill (`remainingHoursBySkill`).

**Computation:** model built as data, serialized to CPLEX LP format (`src/models/lp.ts`), solved by HiGHS with relative MIP gap 0. Phase 1 maximizes value; phase 2 fixes value at the optimum and minimizes hours (tie-break); phase 3 places hours on the least costly qualified people. A no-good cut checks for an alternative selection with equal value. Each prospect is explained by re-solving with its decision flipped, and left-out prospects get the minimum extra hours by person needed to add them (slack LP). Commitments that do not fit return "infeasible" with the exact shortfall per person. Baselines (first come first served, highest value per hour, none) are evaluated with the same constraints.

**Inputs:** people (weekly hours, client-work share, skills, time off, loaded cost), engagements (fee, direct cost, template steps and minutes, eligibility, offer group, owner force in/out), planning period, reserve share. **Outputs:** selected set, total value, value vs baseline, hours used and slack per person, limiting people, per-prospect explanation, alternative optimum.

**Validation:** strong. `tests/models/selection.test.ts` (22 tests): spec fixture (B+C = $5,800 at (12, 20); all 16 subsets enumerated; force A → A+D $4,400; owner 14 → A+B $6,600), greedy-failure case (optimum 14 vs greedy 9), equality, zero hours, negative values, NaN rejection, ties, empty input, ineligible, commitments over capacity, offer groups, owner-only skills, overlapping skills, labor charging, and **60 random instances checked against an independent oracle** (`tests/oracles/selectionOracle.ts`: subset enumeration plus max-flow feasibility, no LP).

**Assumptions, weaknesses and possible errors (critical):**
1. **Planning-period mismatch (most important modeling weakness).** The model requires a prospect's *entire* remaining effort, plus *all* remaining work of every active engagement, to fit inside the next 3 weeks. Real engagements run for weeks or months, and active engagements' target dates often fall beyond the horizon. Result: committed load is overstated and long prospects are penalized. Fix options: a multi-period model (monthly buckets with each engagement's hours spread over its expected duration), or a horizon matched to typical engagement length with commitments pro-rated. Documented only partially in `docs/MODELS.md`.
2. **Skill hours are divisible across people.** One engagement's preparation hours may be split between two qualified people. Fine for capacity, optimistic for real staffing.
3. **Value ignores labor by default** (short-run argument: salaried time is sunk). Defensible, but it means the model maximizes fees per scarce hour, not profit. Option exists to subtract labor.
4. **All prospects assumed to sign if proposed.** "Chance they sign" was removed because it was an unsupported guess; Performance now counts real outcomes for later use. A reviewer may still ask about this; the answer is in `docs/DECISIONS.md` #17.
5. **Reserve share (15%) is arbitrary.** The newsvendor model that could set it is hidden and not linked.
6. **Demo data is fictional and tuned** so staff preparation time binds (result: $150,445 vs $135,735 first come). Real conclusions need the owner's real hours, skills, fees and effort.

### 2.2 Day schedule (optimization) — `src/models/schedule.ts`

**Decision:** who does which ready step on which working day, meeting target dates, without overloading anyone.

**Formulation:** binary `w_je` (task j assigned to eligible employee e), continuous `h_jet ≥ 0` (hours on day t), binary `c_jt` (task complete by end of day t, monotone). Constraints: one owner per task; hours only for the assigned owner and within daily availability; total daily hours ≤ availability; completion requires all hours done; precedence with a **next-day rule** (successor starts the working day after its predecessor finishes); release days; hard deadlines; locked and in-progress owners. Objective (weighted, not lexicographic): 1000 per hour carried past the horizon + 10 per open task-day + 25 per reassignment + 0.05 per labor dollar. If infeasible, a repair run relaxes deadlines with a 5,000-per-day lateness penalty and reports which tasks would be late. Cycles and unstaffable tasks are rejected before solving.

**Inputs:** ready staff steps (from active engagements; steps behind open client requests are excluded with a reason), daily availability (`weeklyHours / workdays × productiveShare`), engagement target date as each step's deadline, current assignees. Horizon: fixed 10 working days (`SCHEDULE_DAYS`). **Outputs:** assignee and hours per day per task, finish day, carried hours, lateness, per-person load.

**Validation:** partial. `tests/models/schedule.test.ts` (9 tests): spec fixture (prep → E2, review → E1 next day), infeasible when the reviewer has no time, no double booking, cycle and unqualified rejection, locks, carry-over, release and current-owner preference, and a 24-task instance verified by an **independent constraint checker** (feasibility, not optimality). There is no brute-force oracle confirming the schedule is optimal.

**Weaknesses and inconsistencies:**
1. **Daily capacity ignores the 15% reserve** used by the selection model, so the two models use different capacity definitions.
2. **Different horizons:** selection uses 3 weeks (15 working days), schedule uses 10 working days.
3. **Every step inherits the engagement's single target date** (steps have no dates of their own, by owner request). This makes early steps look less urgent than they are.
4. **Objective weights are arbitrary**, so "optimal" is optimal for these weights only.
5. **Day granularity only** (no meetings or hours of the day); the next-day precedence rule is conservative.
6. Client response times are unknown, so blocked work is simply excluded rather than forecast.

### 2.3 Pricing analysis — `src/models/pricing.ts`, UI `src/pages/PlanPricing.tsx`

**Decision:** what fee to quote a prospect.

**Formulas:** full cost = Σ(hours by skill × loaded rate of the cheapest qualified person) + direct costs + overhead per hour × hours. Floor = full cost ÷ (1 − target margin), margin in [0, 1). Value-based fixed fee = estimated first-year client tax savings × your share; suggestion = max(value fee, floor). A fixed fee agreed up front, not contingent on results. `compareFees` (expected contribution of fee options under acceptance probabilities) exists in the model but is no longer used in the UI.

**Validation:** arithmetic tested (`tests/models/analytics.test.ts`): $600 at 25% → $800; invalid margins rejected; contribution vs fully loaded profit reconcile; 25% of $50,000 = $12,500; floor applies when the value fee is lower.

**Weaknesses and errors:**
1. **Inconsistent overhead default:** the UI starts at $40/hour (`PlanPricing.tsx`), but the workspace assumption list says $25 (`src/domain/seed.ts`, `overheadPerHour`). Neither is sourced.
2. Share of savings (25%), target margin (30%), loaded rates and overhead are unresearched placeholders. Inputs reset on reload.
3. There is no savings model: the client's estimated savings must be typed in.
4. Uses the cheapest qualified person's rate per skill, which can understate cost if senior people actually do the work.
5. Professional rules on contingent fees (AICPA, IRS Circular 230) were respected by design (fixed fee), but not researched or cited.

### 2.4 Monte Carlo simulation (hiring) — `src/models/simulation.ts`, UI `src/pages/PlanHiring.tsx`

**Decision:** whether to hire (none, part-time preparer, full-time senior associate) over the next 26 weeks.

**Model:** seeded PRNG (mulberry32), 2,000 trials, common random numbers across options. Weekly event order: absences (each person absent a whole week with probability 4%), hire ramp-up (linear over ramp weeks, cost from start week), compliance hours arrive (95/week in "season" weeks 5 to 20, 55 otherwise), advisory inquiries arrive (0/1/2 per week with probabilities 35/45/20%), each with triangular hours (10, 18, 30) and triangular value ($8k, $18k, $35k), accepted only if the backlog-to-advisory-capacity ratio stays under 3 weeks. Allocation: compliance first from all hours; then advisory, limited to the advisory-capable share (25% of current hours; hires add to it only if marked advisory-capable). Revenue: compliance hours × $150; advisory value recognized on completion. Outputs: mean, median, P10, P90, mean difference vs no hire with standard error, probability the option beats no hire, advisory declined, utilization.

**Validation:** properties only (`tests/models/analytics.test.ts`): reproducible with a fixed seed; zero-variance case equals a hand calculation; identical options differ by exactly zero (CRN works); idle hire loses exactly its cost; standard error shrinks with trials; triangular sampler range and mean. **No independent replication** (Excel or another language), and **no data behind any distribution**.

**Weaknesses and possible errors (critical):**
1. **Inconsistent with the selection model:** staff hours here are `weeklyHours × productiveShare` for everyone, including the owner, and any hour can do compliance. The selection model says the owner does not prepare returns. The simulation therefore overstates compliance capacity.
2. **Acceptance rule uses advisory capacity without subtracting the compliance load**, so in busy weeks it accepts work it cannot start; the backlog then grows.
3. **End-of-horizon truncation:** advisory work unfinished at week 26 earns nothing, which biases against options that start late or ramp slowly.
4. **"Season" is weeks 5 to 20 from today**, not calendar dates. Starting in December, real filing season (late January to April) would be roughly weeks 8 to 20.
5. **Distribution choices are unjustified:** triangular and discrete parameters are guesses; absences are independent across people and weeks; there is no correlation between demand and season for advisory work.
6. Hire costs ($700/week part-time, $1,900/week full-time) are placeholders.
7. Not connected to the selection model: it does not use the actual prospect pipeline or engagement templates.

### 2.5 Decision tree and decision criteria (risk modeling, hidden) — `src/models/decisionTree.ts`

Routing of a new inquiry: full consultation vs short screen first vs refer out, with rollback, probability validation, and maximax, maximin and minimax-regret criteria on a payoff table. Validated against the spec fixture (EV $300 vs $120) and the course's umbrella and Lucky Strike examples. Removed from the UI because the owner found it confusing and it relied on guessed probabilities. **Implication for grading:** the course's risk-modeling content (Week 4) is currently not visible in the app.

### 2.6 Newsvendor capacity reserve (risk modeling, hidden) — `src/models/newsvendor.ts`

Reserve Q owner hours against uncertain late advisory demand: minimize `E[Cu (D − Q)+ + Co (Q − D)+]` by exact enumeration over whole hours up to available capacity; ties → smallest Q; critical ratio reported as a cross-check. Validated on the spec fixture (Q = 20 and 30 tie at 10; choose 20), zero-cost endpoints and capacity caps. **Weak test:** `"course Brilliant Color check"` in `tests/models/analytics.test.ts` only checks that invalid probabilities throw; it does not reproduce the course example. Not linked to the plan's reserve setting.

### 2.7 Screening rule — `src/domain/screening.ts`

Rule-based, not statistical: both reviewer checks (changed advisors often; did not act on earlier advice) → "usually decline" flag; one → review flag. Flags only; the owner decides. Tested.

### 2.8 Descriptive analytics — `src/pages/Performance.tsx`

Actual ÷ estimate effort by template (suppressed under 3 engagements), elapsed-time shares waiting on clients vs inside the firm, proposals signed and declined (acceptance rate after 5 decisions). Computed on fictional history.

### 2.9 Forecasting

**Not implemented.** No time-series or regression forecast of demand, workload or seasonality exists. The Hiring simulation uses a hand-entered two-level seasonal pattern.

---

## 3. Remaining work

### 3.1 Functionality still to build

1. Persist Pricing and Hiring inputs to the workspace (they reset on reload).
2. Real data entry for the owner's actual team, fees and templates (the UI supports editing; the data has not been supplied).
3. Real-world items, out of scope for the class: server, database, real authentication, document storage, email delivery (`docs/SECURITY.md` gate).

### 3.2 Analytical work incomplete

1. Fix the planning-period mismatch in selection (§2.1 item 1): multi-period or pro-rated commitments.
2. Make the simulation consistent with the qualification model and fix the acceptance rule, truncation and calendar season (§2.4).
3. Align capacity definitions across selection and schedule (reserve, horizon).
4. Sensitivity analysis: none exists (fees, capacity, effort estimates, planning period, reserve).
5. Justify simulation distributions with sources (filing-season timing, absence rates, advisory demand).
6. No forecasting component.
7. Decide whether to restore the decision tree and newsvendor in a simple form, or present them as offline analysis.

### 3.3 Existing features that need improvement

- Overhead default inconsistency ($25 vs $40).
- Plan horizon and reserve need short, plain-language explanations of what they mean in the UI (currently only in technical docs).
- Explanations for left-out prospects are good; the "limits the plan" summary could show the value of one more hour of the limiting person (shadow value via re-solve) to support hiring arguments.
- The private claude.ai link must be checked to confirm the solver runs there; the professor needs access (Share menu).

### 3.4 Testing and validation still necessary

1. **Independent Excel replication** of the selection model (spec fixture and the demo instance with Excel Solver), pricing, newsvendor and decision tree. The course (Week 5, "Check it against your spreadsheet") explicitly expects this.
2. Independent replication of the Monte Carlo (Excel/Python) to confirm means and percentiles within simulation error.
3. A brute-force or exact check of schedule optimality on small instances.
4. Replace the weak "Brilliant Color" test with the real course example.
5. Browser tests for Pricing numbers, Hiring results, intake decline flow, schedule infeasibility, dark mode, and manager screens at phone width.
6. Accessibility audit (axe) and keyboard pass (not done).
7. Verify the shared claude.ai build end to end.

### 3.5 Priorities: presentation vs commercial use

**For the presentation (highest return):**
1. Clear GAP slides in class terms for the selection model (objective, decision variables, constraints) and the simulation (random variables, distributions).
2. Excel validation that matches the app (screenshot or table comparison).
3. Sensitivity/scenario results that produce actionable recommendations (for example: "one more preparer hour per week is worth $X; hiring a part-time preparer pays off in Y% of simulated futures").
4. Fix the planning-period weakness, or at least state it as a limitation with its direction of bias.
5. A live demo script on a working link.

**For eventual commercial use:** real data, server and authentication, multi-period planning, integration with the firm's existing intake form and document systems, real email, security and professional review.

---

## 4. Independent workstreams for a technically capable teammate

Each is designed to need no changes to the app's UI code, so it cannot collide with ongoing app work. Code contributions, if any, go through pull requests touching only `tests/` or a new `analysis/` folder.

### A. Excel replication and model validation workbook
- **Academic value:** very high. The course explicitly teaches "test against answers you already know" and checking app output against a spreadsheet. Directly supports the methodology and thoroughness criteria.
- **Difficulty:** medium (Excel Solver integer programming; the selection model with skills needs per-person-per-skill hour variables).
- **Dependencies:** `docs/MODELS.md`, `tests/models/*.test.ts` fixtures, and the demo data (export via Settings → Data → Export as JSON when running locally).
- **Deliverables:** `DROverview_validation.xlsx` with tabs: Selection (spec fixture A to D and the demo instance), Pricing, Newsvendor, Decision tree, Simulation sanity check; a comparison table app vs Excel; 2 appendix slides.
- **Contribution to the app:** any mismatch becomes a new known-answer test in `tests/models` (pull request).

### B. Monte Carlo assumptions, distribution selection and replication
- **Academic value:** high. Week 5 covers how to choose distributions when there is no data; currently the simulation's parameters are unsupported.
- **Difficulty:** medium.
- **Dependencies:** `src/models/simulation.ts` (read the event order), the interview notes (paraphrased in `PROJECT_CONTEXT.md`).
- **Deliverables:** a short sourced memo justifying each parameter (filing-season timing and volume, absence rates, advisory demand, hire costs and ramp time), a replication in Excel or Python with matching results within standard error, and a list of model fixes (the four issues in §2.4) with expected impact.
- **Contribution:** recommended default parameters and fixes handed to the app owner as a pull request description or issue.

### C. Sensitivity and scenario analysis
- **Academic value:** high. Turns a single optimal answer into insights the owner can act on, which helps clarity and recommendations.
- **Difficulty:** low to medium (use the app's what-ifs, or the Excel model from A).
- **Dependencies:** A for Excel-based analysis, or a local copy of the app.
- **Deliverables:** tornado chart of plan value vs fees, effort estimates, staff hours and planning period; value of one extra hour per person; break-even analysis for hiring (combine with B); 2 or 3 presentation slides with recommendations.
- **Contribution:** may justify a small UI addition later (for example "value of one more hour"), built by the app owner.

### D. Automated testing and validation fixtures (code)
- **Academic value:** medium (supports "verify that the app works correctly", which the project description requires).
- **Difficulty:** medium (TypeScript, Vitest, Playwright).
- **Dependencies:** a local clone; `npm run check`, `npm run e2e`.
- **Deliverables:** pull requests adding the real Brilliant Color known-answer test, a small brute-force schedule oracle, browser checks for Pricing, Hiring, intake decline and schedule infeasibility, and an axe accessibility check. Only files under `tests/`.
- **Contribution:** protects the app from regressions; CI runs them on every pull request.

### E. Research supporting assumptions and industry context
- **Academic value:** high for the thoroughness criterion (industry understanding is 25% of the grade) and currently missing.
- **Difficulty:** low to medium.
- **Deliverables:** sourced memo and 2 or 3 slides on CPA firm economics (utilization and billable hours, value pricing norms, compliance vs advisory margins), tax-season workload patterns, competition from software and AI preparers, and professional rules on contingent fees. Replace placeholder assumptions where sources exist.

### F. Additional analytics (optional, needs coordination)
- **Workload forecast:** a simple seasonal forecast of weekly compliance hours (from the owner's past client counts, if he shares them) to feed the Hiring simulation. Medium-high difficulty; requires data and app integration by the app owner.
- **Decision-tree analysis offline:** reproduce the intake routing tree in Excel with real-ish probabilities from the interview (about a third of inquiries are not a fit) for a risk-modeling slide, without restoring the confusing UI.

---

## 5. Course alignment

| Requirement or criterion | Current state | Risk |
| --- | --- | --- |
| Decision tool (web app) the interviewee could use | Strong: working, branded locally, connected workflow, real optimization | Must be accessible to the professor (verify the shared link and grant access) |
| At least one method (optimization, risk modeling, Monte Carlo) | Optimization strong; Monte Carlo present; risk modeling (decision tree, newsvendor) hidden | Low; but showing the risk modeling explicitly strengthens methodology |
| Verify the app works correctly | Unit, oracle and browser tests; CI | Course-style spreadsheet validation missing (workstream A) |
| Thoroughness: industry, objectives, decisions, risks, trade-offs, constraints, tools | Interview captured in docs; app encodes constraints and the owner's rules | No industry research or external sources in the project (workstream E) |
| Choice of methodology | Knapsack/staffing MILP matches Week 3; MC matches Week 5 | Planning-period weakness and simulation inconsistencies could be questioned; fix or present as limitations |
| Clarity | App copy simplified per feedback | Need GAP slides in class vocabulary, one or two metrics per slide, a crisp demo script |
| Style | App looks professional and branded | Deck not started |
| Recommendations to the interviewee | The app produces them for fictional data | No concrete, defensible recommendations yet (needs sensitivity analysis and real or realistic inputs) |
| Forecasting (module I) | None | Not required; optional |

**Most likely reasons to miss the top grade right now:** no presentation deck; no spreadsheet validation; no sensitivity analysis or concrete recommendations; risk-modeling content not visible; thin industry research; known modeling inconsistencies that a sharp reviewer (the instructor is also the client) could find.

---

## 6. Recommended delegation

**Assign to the technically capable teammate (one coherent, independently owned workstream): "Analytics validation, risk and sensitivity."** It combines A, B and C, with D as an optional code component:

1. Build the Excel validation workbook (A) and confirm the app's numbers.
2. Research and justify the Monte Carlo assumptions, replicate the simulation, and list fixes (B).
3. Run the sensitivity and scenario analysis and draft the recommendation slides (C).
4. Optionally, submit test-only pull requests (D) for any new known answers.
5. Deliver the methodology and validation section of the presentation (GAP, formulation, validation, limitations), about 3 to 4 minutes of the talk.

Why this split: it is substantial and visible in the grade (methodology, thoroughness, clarity), it is independent of UI work, it directly finds and documents the modeling weaknesses above, and its outputs feed both the presentation and the app's test suite.

**Keep under your control:**
- The application code and UI, the data model and any model changes in `src/models` (including fixing the planning-period weakness and aligning the simulation), applied through your own pull requests.
- Merging pull requests and the `main` branch.
- Communication with the owner (real data, approvals), and the live demo.
- The overall presentation story and the final deck.

**Suggested coordination:** the teammate works in Excel and an `analysis/` folder (or a branch touching only `tests/`), claims the work in `ROADMAP.md`, and reports discrepancies as issues or pull request descriptions rather than changing model code. You decide which fixes enter the app.
