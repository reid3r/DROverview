# Collaboration

Two people work on DROverview, each with their own Claude. This file says how to work in parallel without overwriting each other, and how a new collaborator gets started. Claude follows `CLAUDE.md`; this file is the human-readable version plus onboarding.

## 1. How we work together

**The repository is the shared memory.** Claude does not remember other people's conversations. Anything important (a decision, a request from the owner, a half-finished idea) must end up in `ROADMAP.md`, `CHANGELOG.md`, `docs/DECISIONS.md` or `PROJECT_CONTEXT.md`, or the other person's Claude will not know it.

**Branches.** `main` is the version everyone trusts. Nobody commits to it directly. Each piece of work gets its own branch (`yourname/short-topic`), and comes back to `main` through a pull request.

**One piece of work at a time, claimed.** Before starting, Claude adds a line to the **In progress** table in `ROADMAP.md`, so the other person sees who is changing what. If two people need the same screen, agree who goes first.

**Pull requests.** When the work is done and tested, Claude opens a pull request into `main` using the template (what changed, why, how it was tested, docs updated). GitHub runs the automatic check (type check, 104+ unit tests, build, browser journey). The other collaborator, or you after reading it, approves; only then is it merged. Claude never merges without your go-ahead.

**Conflicts.** If both people changed the same lines, Git reports a conflict. Claude explains both versions in plain words and asks which intent to keep; it never silently picks one or force-pushes.

**After merging.** Everyone's Claude runs `npm run context` at the start of the next session, which shows what is new on `main`.

## 2. A normal session (for either person)

1. Open Claude on this repository and say what you want, for example: "Add a notes field to the client drawer."
2. Claude briefs you first: what changed since last time, what the other person is doing, and whether your request overlaps.
3. Claude creates a branch, claims the work in `ROADMAP.md`, makes the change, runs the tests, and shows you the result (screenshots if you ask).
4. You review. Ask for changes in plain words until it is right.
5. Say "open a pull request". Claude updates `CHANGELOG.md` and the other docs, pushes, and opens it.
6. When the check is green and you (or the other person) are happy, say "merge it".

You never need to type Git commands yourself; ask Claude.

## 3. Rules that protect the app

- No direct commits to `main`, no force-pushing, no deleting someone else's branch.
- Tests must pass before merging; a failing test is fixed, never switched off.
- Do not undo something from `docs/DECISIONS.md` without saying why and recording it.
- No secrets, passwords, real client data or interview transcripts in the repository (`private/` is git-ignored for reference files).
- The app's math must stay real (optimization in `src/models`), and no invented numbers.

## 4. One-time setup by the repository owner (manual)

1. **Create `main`:** today the only branch is `claude/determined-faraday-sv469z`. On GitHub: open the branch list, create a branch named `main` from it, then in Settings, General, Default branch, choose `main`. (Or ask Claude to create `main` from the current work.)
2. **Collaborator access:** already invited. They must accept the invitation email.
3. **Actions:** Settings, Actions, General: allow GitHub Actions for this repository (on by default).
4. **Branch protection (optional, needs a paid GitHub plan for private repositories):** Settings, Branches, add a rule for `main`: require a pull request, require the "CI" check to pass, block force pushes. On the free plan we follow these rules by convention and the CI result still shows on every pull request.
5. **Claude access for the collaborator:** they connect their own GitHub account in Claude (claude.ai, Settings, Connectors, GitHub, or when starting a Claude Code session) and, if asked, install the Claude GitHub app for this repository.

## 5. Onboarding the new collaborator

### What they need

- A GitHub account with the invitation accepted.
- A Claude account (Pro or higher) with Claude Code. Easiest is Claude Code on the web (claude.ai/code): no installation, pick the repository, and work in the browser.
- Optional, to run the app on their own computer: Node.js 20+ and Git. Then:
  ```bash
  git clone https://github.com/reid3r/DROverview.git
  ```
  ```bash
  cd DROverview
  ```
  ```bash
  npm install
  ```
  ```bash
  npm run dev
  ```
  Open the address it prints. Sign in with `avery@demofirm.example` and password `demo` (owner view), or use "Demo accounts" under the sign-in form. On Windows PowerShell, run the commands one at a time.

### Copy-and-paste prompt for their first Claude session

Start a Claude Code session on `reid3r/DROverview` and paste this:

```text
I'm joining the DROverview project as the second collaborator. I may not be very technical, so explain things in plain words and do the Git work for me.

Please:
1. Read CLAUDE.md, PROJECT_CONTEXT.md, ROADMAP.md, CHANGELOG.md, DESIGN_SYSTEM.md, COLLABORATION.md and docs/DECISIONS.md, then run `git fetch origin --prune` and `npm run context`, and list open pull requests.
2. Explain to me in under 15 short bullet points: what the app does and for whom, how it works (main screens and the optimization), what is finished, what is in progress and by whom, and what is next on the roadmap.
3. Install dependencies and run `npm run check` to confirm everything works, then tell me the result.
4. Start the app and show me screenshots of the sign-in page, Today, Plan and the client portal so I can see it.
5. Then wait for my request. For every change I ask for: follow CLAUDE.md exactly (new branch from main named with my name, claim the work in ROADMAP.md, keep changes small, run the tests, update CHANGELOG.md and the other docs with what changed and why, and open a pull request only when I say so). Never merge, force-push or change repository settings without asking me. If my request overlaps someone else's in-progress work or open pull request, tell me before changing anything.
```

## 6. How to ask Claude for changes (both people)

Good requests say **what** and **why**: "On Today, the Intake items are too many; show only ones older than 2 days, because staff check intake twice a week." Claude will ask if something is unclear, show you the result, and record the reason. To check what the other person did: "What changed since my last session?" To hand off unfinished work: "Write a handoff note in ROADMAP.md and push my branch."
