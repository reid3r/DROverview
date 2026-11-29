# CLAUDE.md: how to work on DROverview

Two people build this app, each with their own Claude. The repository is the shared memory: anything not written here or in the linked files is lost when a conversation ends. Read this file fully at the start of every session.

## 1. Start of every session (required)

1. Sync and look around:
   ```bash
   git fetch origin --prune
   ```
   ```bash
   npm run context
   ```
   `npm run context` prints your branch, how far it is behind `main`, recent commits on `main`, every other open branch with its last author, and the **In progress** table from `ROADMAP.md`.
2. Read, in this order: `ROADMAP.md` (what is done, claimed, next), the newest entries of `CHANGELOG.md`, and `docs/DECISIONS.md` before proposing anything that changes behavior.
3. List open pull requests (GitHub tools) and check whether any touch the files you are about to change.
4. Tell the person, in a few plain sentences: what changed since their last session, what the other collaborator is working on, and any overlap with what they asked for.
5. If the task overlaps someone else's claimed work or open pull request, stop and ask before editing those files.

## 2. Doing the work

- **Branch first.** Never commit to `main`. Create `<name>/<short-topic>` from the latest `origin/main` (for example `reid/intake-export`, `maya/portal-copy`). Claude Code cloud sessions may use their assigned `claude/...` branch instead.
- **Claim it.** Add a row to the **In progress** table in `ROADMAP.md` (who, branch, what, files) in your first commit, and push early so the other person can see it.
- **Small, meaningful commits.** Say what changed and why in the message.
- **Keep current with main.** Before opening a pull request: `git fetch origin && git merge origin/main`. Resolve conflicts by keeping both people's intent; if you cannot tell what the other change meant, ask the person instead of choosing.
- **Never:** force-push, rewrite shared history, delete branches you did not create, merge your own pull request without the person's explicit go-ahead, disable or weaken a test to make it pass, commit secrets, or deploy.

## 3. Before you say a change is done

```bash
npm run check
```
(type check plus all unit tests). For anything visible in the app, also run the browser journey:
```bash
npm run build && npm run preview
```
```bash
npm run e2e
```
Report the real results. If something fails, say so with the output.

## 4. Keep the shared memory current (part of every pull request)

| You changed | Update |
| --- | --- |
| Anything users would notice | `CHANGELOG.md` (newest first, date, what and why) |
| A feature finished, started or reprioritized | `ROADMAP.md` (move rows; remove your In progress row when merged) |
| A choice someone could reasonably undo later | `docs/DECISIONS.md` (decision, reason, what would change it). Mark old entries "Superseded by #n" instead of deleting them |
| UI patterns, colors, copy rules | `DESIGN_SYSTEM.md` |
| Models, formulas, validation | `docs/MODELS.md` plus a known-answer test |
| Purpose, users, scope, owner input | `PROJECT_CONTEXT.md` |

Write down **why**, not only what. If you are about to reverse something listed in `docs/DECISIONS.md`, say so to the person and record the new reason.

## 5. Hard rules for this project

- **Real math only.** Recommendations come from `src/models` (HiGHS solver). Never replace them with an AI ranking or a heuristic presented as optimal. Report solver status honestly.
- **Validate first.** A model change needs a known-answer test in `tests/models` (and the independent oracle where it applies) before it reaches the UI.
- **Do not make up data.** Unknown values stay `null` and are shown as unknown. Intake shows only questions that are on the firm's form. Demo clients are fictional; real client data never goes in the repository.
- **Recommendation is not approval.** Plans and schedules change data only after the owner approves on current data. What-ifs never change current data.
- **No real sends or uploads.** Messages are labeled simulated.
- **Private material stays out of git.** Interview transcripts, course files and the original spec live in `private/` (git-ignored). Do not commit exact business metrics from the interview. The firm's logo and name in `brand/` are committed with the owner's approval (repository is private).
- Do not change repository visibility, settings, or deploy without the person's approval.

## 6. Code map

- `src/models`: pure math (LP builder, selection MILP, schedule MILP, pricing, simulation; decision tree and newsvendor are tested but not shown). No UI or domain imports.
- `src/domain`: data types, fictional seed, workflow state machine, intake screening, demo accounts, Today list, data-to-model mapping (`planInputs.ts`).
- `src/app`: store (browser persistence), solver worker, plan and schedule actions, app shell and navigation.
- `src/pages`, `src/ui`: screens, shared components, design tokens (`src/ui/styles.css`), branding (`src/ui/Brand.tsx`).
- `tests/models`, `tests/domain`: Vitest. `tests/e2e/journey.mjs`: full browser journey.
- Details: `PROJECT_CONTEXT.md`, `docs/ARCHITECTURE.md`, `docs/MODELS.md`, `DESIGN_SYSTEM.md`.

## 7. Style the owner has asked for

Plain English, short labels, almost no explanatory text on screens (they called long helper text "text barf"). No em dashes. No jargon in the UI (say "Get recommendation", not "run the optimizer"). Editable values must look editable. White light theme by default. Follow `DESIGN_SYSTEM.md`.
