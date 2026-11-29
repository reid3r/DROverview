# Models, assumptions and validation

All models live in `src/models` and are tested in `tests/models` before being connected to the interface. Run `npm run check` to reproduce every result below.

## 1. Engagement selection (P0) — `selection.ts`
**Goal.** Maximize the expected contribution of optional work accepted in the horizon.

**Decisions.** `x_i ∈ {0,1}` take on prospect i. `z_isr ≥ 0` hours of skill s for engagement i done by person (or pool) r.

**Parameters.** `v_i = p_i × (fee_i − direct_i)` (p = chance of signing; blank chance means 1, shown as an assumption). `a_is` remaining hours of skill s (from the engagement's task template, scaled if the total was edited). `H_r` net hours = (weekly hours × weeks − time off) × client-work share × (1 − reserve). `Q(s)` people qualified for s.

**Constraints.**
- `Σ_{r∈Q(s)} z_isr = a_is x_i` (work goes only to qualified people)
- `Σ_{i,s} z_isr ≤ H_r` (nobody over their net hours)
- `x_i = 1` for active engagements (commitments are placed inside the model, so nothing is subtracted twice) and for prospects the owner requires
- `x_i = 0` for ineligible, excluded, or unstaffable prospects
- `Σ_{i∈g} x_i ≤ 1` per offer group (mutually exclusive variants)

**Objective options.** Contribution (default; salaried time is a constraint, not a cash cost this month) or contribution minus loaded labor (`− Σ c_r z_isr`).

**Solution procedure.** HiGHS MIP with relative gap 0. Phase 2 re-solves with the objective fixed at its optimum and minimizes hours (tie-break). Phase 3 fixes the selection and places hours on the least costly qualified people. A no-good cut checks for a different selection with the same objective. Each optional prospect is explained by re-solving with its decision flipped; a left-out prospect also gets the minimum extra hours (by person) to add it on top of the plan, from a slack LP.

**Infeasibility.** If commitments plus required work do not fit, the result is `infeasible` with the exact hours short per person (slack LP). Negative capacity is never clamped to zero.

**Baselines.** First come, first served (by inquiry date), highest value per hour first, or no new work, each evaluated with the same capacity, costs and constraints.

**Limits.** Horizon totals, not day timing (the schedule model checks days). Hours of one skill may be split between qualified people. Hours are reserved in full even when chance < 1 (protects commitments, conservative). Active engagements' remaining work is assumed to fall inside the horizon.

**Validation** (`tests/models/selection.test.ts`):
- Spec fixture (owner 12 h, staff 20 h; A 6000/2400 (8,12), B 4500/1500 (6,8), C 4000/1200 (6,12), D 1800/1000 (2,6)): B + C = $5,800 using (12, 20). All 16 subsets enumerated by hand and by oracle (9 feasible). Capacity (0,0): nothing. Force A: A + D = $4,400 using (10,18). Owner 14: A + B = $6,600 using (14,20). Edits recompute.
- Greedy failure: cap 10, A (9, 6 h), B and C (7, 5 h): optimum B + C = 14; value-per-hour greedy and first-come both get 9.
- Edge cases: equality, zero-hour work, negative value, NaN and negative hours rejected, ties with alternative reported, empty input, forbidden and ineligible, commitments above capacity (infeasible, shortfall 4 h), commitments protected, offer groups, owner-only skills, overlapping qualifications counted once, labor charging.
- 60 random qualification-aware instances agree with an independent oracle (subset enumeration + max-flow feasibility, no LP).

## 2. Day-level schedule (P0 simplified) — `schedule.ts`
Each ready staff step j gets one owner (`w_je`), hours per person per working day (`h_jet`) and a completion day (`c_jt`, monotone). Enforced: daily availability, no double booking, release days, hard deadlines inside the horizon, locked and in-progress owners, precedence with a next-day rule (no intraday claims). Objective weights (documented in code): 1000 per hour carried past the horizon, 10 per open step-day, 25 per reassignment, 0.05 per labor dollar. If deadlines cannot all be met, a repair run relaxes them with a 5000-per-day lateness penalty and reports which steps would be late; deadlines are never moved automatically. Cycles and steps nobody is qualified for are rejected before solving. Steps behind open client requests are excluded and listed with the reason.

**Validation** (`tests/models/schedule.test.ts`): spec fixture assigns preparation to E2 and review to E1 the next day; infeasible when E1 has no time; no double booking; cycle and no-eligible rejection; locks; carry-over; release and current-owner preference; a 24-step, 4-person, 10-day instance checked by an independent constraint checker.

## 3. Pricing (P1) — `pricing.ts`
Contribution = fee − direct expenses. Full cost = Σ hours × loaded rate + direct expenses + overhead per hour × hours (method stated). Floor = full cost ÷ (1 − target margin), margin in [0, 1). Fee options compared by expected contribution under user-stated acceptance chances (a sensitivity, not "optimal pricing"). Tests: $600 at 25% → $800; margins ≥ 1 or < 0 rejected; contribution − fully loaded profit = labor + overhead.

## 3b. Value-based fee — `pricing.ts` `suggestFee`
Fixed fee = estimated first-year tax savings × your share, never below the cost floor. Agreed up front, not contingent on results. Test: $50,000 × 25% = $12,500; with $8,000 savings the $3,000 floor applies.

## 4. Screening decision tree (P1, not shown in the app) — `decisionTree.ts`
Routes: full consultation, short screen first, refer out. Rollback from terminal values; probabilities validated to sum to 1; consistency warning when the screen implies more fits than the overall rate. Maximin and minimax regret shown when probabilities are not trusted. Tests: spec routing fixture (EV 300 vs 120), umbrella example, Lucky Strike criteria from the course slides.

## 5. Capacity reserve (P1, not shown in the app) — `newsvendor.ts`
Reserve Q owner hours before uncertain late advisory demand D. Minimize `E[Cu (D − Q)+ + Co (Q − D)+]` by exact enumeration of every whole hour up to available capacity; ties pick the smallest Q; critical ratio reported as a cross-check. Tests: demand 10/20/30 at .25/.5/.25, Cu 3, Co 1: Q = 20 and 30 tie at 10, choose 20; capacity cap; zero-cost endpoints.

## 6. Hiring simulation (P1) — `simulation.ts`
Seeded weekly Monte Carlo (mulberry32) with documented event order: absences, hire ramp, compliance season, advisory inquiries (accepted only if the projected backlog stays under a limit), allocation (compliance first), recognition on completion. All options run on the same draws (common random numbers). Reports mean, median, P10/P90, difference vs no hire with a 95% Monte Carlo interval, chance of beating no hire, advisory turned away, utilization. Tests: reproducible seed, zero-variance run equals hand calculation, identical options differ by exactly 0, idle hire costs exactly its weekly cost, standard error shrinks with trials, sampler range and mean.

## Assumptions policy
Every number a model uses is editable where it is used. Demo values are fictional and labeled. Figures from the owner interview are kept in private notes and are entered by the owner, never shipped in this public repository.
