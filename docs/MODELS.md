# Models, assumptions and validation

All models live in `src/models` and are tested in `tests/models` (and `tests/domain` where they meet the firm's data) before they reach the screens. `npm run check` reproduces every result below.

Each model is written the way the course writes them (Week 5 "GAP" slide): **D**ecisions, **R**andom variables (or fixed parameters when nothing is random), **O**bjective, **C**onstraints. Then how it is solved and how it is checked.

## 0. Shared rules (one source of truth)

Every model uses the same three things, so the plan, the day schedule and the hiring simulation cannot disagree.

| Rule | Where | Value |
| --- | --- | --- |
| Net hours of a person in a period | `src/models/capacity.ts` `netHours` | paid = weekly hours ÷ workdays a week × workdays × season factor; productive = max(0, paid − time off) × client-work share; net = productive × (1 − buffer) |
| Buffer held back for urgent work | `ASSUMPTIONS.reserveShare` | 15% |
| Owner prepares returns | `ASSUMPTIONS.ownerPreparesReturns` | No (owner reviews, signs off and does strategy) |
| Tax season calendar | `ASSUMPTIONS.seasonReturnShare`, `seasonHoursFactor` | Feb to Apr carry 69% of return work; staff work up to 20% longer weeks then |
| Partial work | `planInputs.shareInHorizon` | A job that runs past the plan period counts only the share done inside it |

All assumptions live in `src/domain/assumptions.ts`. Each has a value, unit, source (IRS deadline, owner goal, approximate from the interview, course, derived, or **placeholder, to confirm with David**) and a note. The Hiring and Risk screens list sources; "Export for Excel" writes them out.

## 1. Which prospects to take on (selection MILP) · `selection.ts`, `planInputs.ts`

The plan period is 6 or 12 calendar months starting today (the current month is partial). Hours are tracked per person per month.

**D.** `x_i ∈ {0,1}`: take on prospect variant i. Strategy prospects have two variants, start next month or start in May after tax season; at most one variant of an engagement runs. `z_isr ≥ 0`: hours of skill s for i done by resource r, where a resource is a person in a month (`emp-marcus@2027-03`).

**R.** None: this is a deterministic plan on expected hours. Uncertainty is handled by the 15% buffer (sized in section 6) and tested by the simulation (section 4).

Parameters:
- `v_i` = (fee − direct costs) × share of the work inside the plan period × (1 − 1% for each month a strategy client waits).
- `a_is,m` = hours of skill s in month m, from the engagement's task template, spread by its timing:
  - returns follow the season shares;
  - strategy work runs 3 months from its start;
  - active work runs from today to its due date.
- `H_r` = net hours of person p in month m (section 0).
- Returning clients (160 individual + 32 business returns at 95% retention) are a commitment called `book-returning`, so tax season is full before any prospect is considered.

**O.** Maximize `Σ v_i x_i`.

**C.**
- `Σ_{r∈Q(s,m)} z_isr = a_is,m x_i`: work goes only to people qualified for it, in the month it happens.
- `Σ_{i,s} z_isr ≤ H_r`: nobody goes over their net hours in any month.
- `x_i = 1` for commitments (returning book, active work) and owner-required prospects; `x_i = 0` for ineligible or excluded ones.
- `Σ_{i∈g} x_i ≤ 1` per offer group and per engagement's start-month variants.

**Solved by.** HiGHS MIP with relative gap 0, then:
- a tie-break that keeps the same value with fewer hours;
- placement on the cheapest qualified people;
- a check for a different selection with the same value.

Each prospect is explained by re-solving with it flipped (all start months together). A left-out prospect also gets the smallest extra hours per person and month that would let it in.

**Checked by** (`tests/models/selection.test.ts`, `tests/models/monthly.test.ts`, `tests/domain/workflow.test.ts`):
- The spec fixture gives B + C = $5,800, plus all 16 subsets by hand and by an independent oracle.
- A greedy-failure case.
- 60 random instances agree with the oracle.
- **Start month, hand solved.** The owner has 10 h in January and 20 h in May. X needs 15 h and is worth $1,000 now or $990 in May; Y needs 8 h in January and is worth $800. Best is Y now and X in May, $1,790. With 25 h in January both start now, $1,800. Two start months of one engagement never both run.
- Demo: Marcus's February to April is fully booked, strategy prospects move to May, and the plan beats first come.

**Compared with simple rules** (`baselineSelection`, shown for both on the Plan screen). Same hours, skills, commitments and groups:
- first come, first served: accept in arrival order while the plan still fits;
- highest value per hour first: accept by fee after direct costs per hour while it still fits.

Demo: recommended $149,474 (12 prospects) vs first come $125,777 (8) vs value per hour $119,054 (6).

**What-ifs** (`whatIf.ts`). Each line changes one input and solves the whole MILP again; nothing is approximated with a shadow price.
- Extra hours for the one or two busiest people (+1, +5, +10, +40 h over the plan period), placed in the months they are full or within 2% of full. Cost of those hours = hours × their loaded hourly cost; net = gain − cost.
- Everyone 2% or 5% fewer hours; prospect work or all work 10% longer; fees after direct costs 20% lower or higher.
- A line whose commitments no longer fit says so; it is never shown as $0.

Demo results: Marcus +1/+5/+10 h add $0, +40 h adds $2,468 (cost $1,800). Priya +5 h adds $1,274 (cost $310), +40 h adds $4,770. Everyone 2% fewer hours costs $10,245; 5% fewer does not fit. All work 10% longer does not fit. Fees ±20% change the value by ±$29,895 with the same prospects.

Checked by `tests/models/whatIf.test.ts` (hand solved: +1 h adds nothing, +5 h adds the second job; value per hour picks the worse job; every row equals the brute-force oracle; inputs are not changed) and `tests/domain/whatIfDemo.test.ts` (the recommendation is at least as good as both rules; gains never fall as hours grow).

**Every combination** (`enumerate.ts`, Plan screen "How the plan was found"). A combination takes, for each offer group, nothing or one option (start-month variants share a group); ineligible and left-out prospects are skipped and owner-required ones are always in. Hours fit when, for every set of linked skills, demand is at most the hours of the people qualified for at least one of them (Hall's condition, exact for this transportation structure). Demo: 77,760 possible, 38,468 fit, one best plan at $149,474, equal to the solver. The solver's effort is HiGHS's branch-and-bound node count (1 in the demo: cuts and bounds prove the optimum at the root). Checked by `tests/models/enumerate.test.ts` (hand cases, 80 random instances against the max-flow oracle) and `tests/domain/enumerateDemo.test.ts`.

**Extra hours chart.** For the chosen person, re-solve with +5, +10, +20, +40, +60, +80 h (placed in that person's full months). Only those points are solved; lines between them are drawn dashed and labeled not solved. Extra labor cost = hours × cost of an extra hour (`plan.extraHourCost`, placeholder $75/h, editable); net = added contribution − cost; break-even = added contribution ÷ hours. Checked by the cost and break-even test in `tests/models/enumerate.test.ts`.

## 2. Day schedule (MILP) · `schedule.ts`

**D.** Who does each ready step (`w_je`), hours per person per day (`h_jet`), completion day (`c_jt`).

**R.** None.

**O.** One weighted sum (not a strict lexicographic order): hours carried past the horizon (1000 per hour), open step-days (10 per step per day), reassignments (25 each), labor dollars (0.05 per $), and a tiny tie-break of 0.01 per hour per day index so work is done as early as possible (it removes slivers of a few minutes and is too small to change who does a step). Deadlines are hard constraints, not weights. In a repair run a late day costs 5000. The weights make carry-over dominate everything else in practice, but this is a weighted model and is described that way.

**C.**
- Daily net hours from `dailyCapacity`, the same `netHours` with the season factor, time off and the 15% buffer (the reserve is not scheduled; it is held for urgent work).
- Only qualified people; one accountable person per step; locked and in-progress steps keep their owner.
- No double booking.
- Release days, hard deadlines, and precedence with a next-day rule (a step starts the working day after the one before it finishes; no claims about time of day). Zero-hour milestones such as an approval also wait for their predecessor and release day.

**Horizon and scope.** 10 working days, tactical. It is not the 12-month plan. Only ready staff steps are scheduled; steps waiting on a client or an earlier unfinished step are listed as excluded, with their count shown on screen.

**Deadlines** (`scheduleDue`). A step's own deadline wins; otherwise its engagement's target date applies. In the demo three steps have deadlines inside the window and each binds (Okafor review: 10 h of prep at 5.78 h a day ends day 2, so review is day 3, its due day). A date inside the window maps to the last working day on or before it (a Saturday deadline means Friday). A date already passed is scheduled on day 1 and reported as past due, never as on time. A date after the window is not enforced here.

**Reported hours** (`cleanHours`). One tolerance: values under 0.0001 h are solver noise and become 0; everything else keeps 4 decimals, so a real 3 minute step shows as 3 min, never as 0 h. Person loads are the sum of the same cleaned numbers.

**Approval.** Only a current, valid proposal can be approved, once. Unticked changes keep their owner and the run is marked partly approved, with a prompt to propose again, because the mix has not been checked by the solver.

If deadlines cannot all be met, a repair run reports which steps would be late; deadlines are never moved.

**Checked by** `tests/models/schedule.test.ts` (spec fixture, infeasible cases, cycles, locks, carry-over, a 24-step instance against an independent constraint checker) and `tests/models/scheduleEdges.test.ts` (tolerance, tiny allocations, zero-hour milestones, weekend and past-due deadlines, repair reporting, time off, invalid locks, and a brute-force cross-check). Approval rules: `tests/domain/scheduleApproval.test.ts`. Demo deadlines and an impossible-deadline repair: `tests/domain/scheduleDemo.test.ts`.

## 3. Pricing · `pricing.ts`

**D.** The fee.

**R.** None (acceptance chances in fee comparisons are stated by the user).

**O.** Report the cost floor and a value-based fee.

**C.**
- Floor = full cost ÷ (1 − target margin).
- Full cost = labor + overhead × hours + direct costs.
- Overhead is **$40 an hour everywhere** (`ASSUMPTIONS.overheadPerHour`, placeholder to confirm). The value fee is 25% of estimated first-year savings, never below the floor.

**Checked by:**
- $600 at 25% gives $800.
- Contribution minus fully loaded profit equals labor plus overhead.
- 25% of $50,000 is $12,500.
- With $8,000 savings the floor applies.

## 4. Hiring simulation (monthly Monte Carlo) · `simulation.ts`, `hiringInputs.ts`

**Illustrative.** Hire costs, demand and sign-up rates are placeholders until David confirms them; the screen says so. The optimization models above are the main result.

**D.** Which option: current team, seasonal preparer (Jan to Apr), part-time preparer, or full-time associate. A late seasonal option starting in February is used by the decision tree.

**R.** Each trial draws:
- how many returning clients stay (Binomial(192, 0.95));
- weekly absences per person (4% a week);
- strategy inquiries a month (2 to 7);
- whether each inquiry fits (2/3), signs (60%) and would wait until May (70%);
- strategy hours (triangular 12/19/32) and fee (triangular $9K/$18K/$32K);
- new return clients asking December to March (2 to 10 a month).

**O.** For each option report:
- mean, P10, median and P90 revenue;
- profit (revenue − hire cost);
- **chance of reaching last year × 1.2**;
- difference vs the current team, with standard error and the chance it beats the current team;
- clients turned away;
- utilization.

**C.** Three pools of hours each month: owner, preparers, admin. Each person's hours come from section 0, less that trial's absences. Each month runs in this order:
1. Return work arrives in the season's shape.
2. New return clients are accepted only if their work fits before April 15.
3. Every inquiry costs the owner a 1.5 h first meeting.
4. A signed strategy client starts now if the work fits in the next 3 months; otherwise, if they are willing, in May if it fits then; otherwise they are turned away.
5. Hours go to returns first, then strategy in order.
6. Fees count as the work is done.

A hire costs its monthly cost only in months it works. All options use the same draws (common random numbers). Seed 20261209.

**Checked by** (`tests/models/analytics.test.ts`):
- the fixed seed reproduces exactly;
- with no randomness the result equals the hand calculation ($5,000 returns + 3 × $1,000 strategy = $8,000);
- too little owner time turns clients away;
- identical options differ by exactly $0;
- a seasonal hire costs $1,000 (one working month) and an all-year one $3,000 when there is no unmet work;
- **the Monte Carlo mean matches the analytic mean**: 200 clients × 90% × $500 = $90,000, within 4 standard errors over 4,000 trials;
- bad inputs are rejected.

## 5. Hire now, wait, or contract help (decision tree) · `decisionTree.ts`, `hiringTree.ts`

**D.** At the root:
- hire a full-time associate now;
- contract seasonal help now;
- wait and see.

After waiting, once demand is known: stay as is, or bring in seasonal help late (from February).

**R.** Demand state: lower, typical or higher. Trials are split into thirds by demand (strategy clients who would sign plus new return clients). Chances are the share of trials in each third.

**O.** Maximize expected profit vs the current team. The payoff of each leaf is the average simulated profit difference in that state, on the same draws. Fold back from the leaves: each circle is the probability-weighted average, each square takes the best branch.

**C.** Probabilities add to 1 (validated). Hire now and contract help are chosen before demand is known.

**Checked by** (`tests/domain/hiringTree.test.ts`):
- **Hand solved.** Hire pays −10, 0, 40 (EV 10); late help pays −5, 5, 20, so waiting is worth (0 + 5 + 20) ÷ 3 = 8.33 and the tree picks hire.
- On the demo data, each committed branch folds back to exactly the simulation's average for that option.
- Waiting is worth at least as much as either late choice made blind.

The course routing tree, the umbrella example and the Lucky Strike criteria are also tested.

**Brilliant Color (Week 5 slides).**
- Cases cost $25 and sell for $100. Demand is 100, 200 or 300 with equal chances.
- Expected profit is $7,500, $11,667 and $12,500, so stock 300.
- The newsvendor (Cu 75, Co 25, critical ratio 0.75) and the folded-back tree both give this answer, and the test checks both.

## 6. How much time to hold back (newsvendor) · `newsvendor.ts`, Risk screen

**D.** Q = hours a month held back for new strategy work.

**R.** D = unplanned hours a month. D = inquiries (2 to 7, same chances as the simulation) × (1.5 h first meeting + 2/3 × 60% × 19 h typical strategy work).

**O.** Minimize `E[Cu (D − Q)+ + Co (Q − D)+]`, where:
- Cu = typical strategy fee per hour − overhead ($18,000 ÷ 19 − $40 = $907);
- Co = overhead per idle hour ($40).

Solved by exact enumeration of every whole hour. The critical ratio Cu ÷ (Cu + Co) = 96% is reported as a cross-check: hold the smallest Q with P(D ≤ Q) ≥ 96%.

**C.** 0 ≤ Q ≤ hours available.

**Checked by:**
- Demand 10/20/30 at .25/.5/.25 with Cu 3, Co 1 gives Q = 20 (tied with 30).
- The capacity cap holds.
- Zero-cost endpoints behave.
- Brilliant Color (above).

Demo result: hold back about 64 h a month; the 15% buffer holds 69 h, so the buffer is about right for new work alone. It also absorbs rework.

## Assumptions policy

- Every number a model uses comes from `src/domain/assumptions.ts` or the workspace, with its source shown.
- Placeholders are labeled "to confirm with David".
- Demo clients are fictional.
- Exact figures from the owner interview stay in private notes. Approximate ones are marked "approximate, from interview".
