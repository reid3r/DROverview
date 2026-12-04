# Changelog

Newest first. Each entry: date, who, what changed for users, and why. Link the decision in `docs/DECISIONS.md` when there is one.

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
