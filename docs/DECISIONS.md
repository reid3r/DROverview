# Decisions log

Each entry: decision, reason, and what would change it.

1. **Static web app with in-browser solver.** The course hosts decision tools on GitHub Pages; a static build needs no server, costs nothing and keeps the demo private to each browser. HiGHS (MIT) via WebAssembly gives a real MILP solver. Revisit for the real pilot, which needs a server for authentication and shared data.
2. **Qualification-aware capacity instead of fixed "advisor hours / staff hours".** The spec's two-pool split is one special case. Modeling people with skills and engagements as hours by skill avoids double counting people who can do several kinds of work, and makes owner-only work explicit. A pooled mode remains for rough checks and is labeled as such.
3. **Commitments inside the model, not subtracted first.** Subtracting committed hours per person requires guessing who does them; placing them in the same model is exact and reports a true shortfall when they do not fit.
4. **Contribution, not fully loaded profit, drives selection.** Salaried time is already paid this month; its real limit is hours, which the constraints capture. Labor cost can be subtracted as an option, and the pricing view shows fully loaded profit for long-run fees.
5. **Hours reserved in full when chance of signing is below 1.** Scaling hours by probability would create capacity that does not exist if several prospects sign. Expected value scales only contribution.
6. **Lexicographic ties and counterfactual explanations.** Ties go to fewer hours; alternative optima are reported. "Why not selected" comes from re-solving, not from a value-per-hour ranking (which the greedy-failure test shows can be wrong).
7. **Day-level schedule with a next-day precedence rule.** Honest about resolution (no intraday claims), tractable in the browser, and still catches real conflicts. Finer time slots are a later upgrade.
8. **Recommendation ≠ approval.** Plans move approved prospects to "proposal" only; signing is recorded separately. Schedules change assignments only after approval. Stale results are hidden until rerun.
9. **Individual accounts with My work / Team views** (owner's request, November 2026). Everyone signs in as themselves; firm users toggle between their own work and the team overview. The owner keeps economics (Clients, Plan, Performance); staff see operations only. In the static demo sign-in is an account picker without passwords; real authentication requires the server pilot.
10. **Client reviews by the engagement lead or owner only.** Keeps one accountable reviewer per engagement.
11. **Fictional, deterministic seed with a fixed demo date.** Makes the demo story reproducible (owner time limits the plan; optimum beats first-come by a visible amount) while being clearly synthetic.
12. **No interview figures in the public seed.** The spec forbids exact business metrics in the public repository; the owner enters real values.
13. **Intake review and owner approval** (owner follow-up, November 2026). Staff analyze each intake questionnaire and recommend; the owner approves. Every client deliverable ends in an owner approval step, and the owner does not prepare or technically review work. This moves the binding constraint in the demo from owner time to staff preparation time, which matches the interview ("staff limits growth most").
14. **Screening rule as a flag, not an automatic decision.** Advisor-history and follow-through are screened by an editable rule; only the owner changes eligibility.
15. **Branding kept out of public artifacts.** The firm's logo and name are loaded at build time from a git-ignored folder. The public repository and the shared claude.ai page stay unbranded until the owner approves public use.
