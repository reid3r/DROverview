<p align="center"><img src="brand/logo.png" alt="DR Tax & Financial Advisors" width="160"></p>

# DROverview

Decision support and connected workflow for a small tax and advisory practice. Built for a Johns Hopkins Carey Business School Business Analytics group project.

**Demo with fictional client data.** Built for DR Tax & Financial Advisors; client names, fees and hours are made up. Nothing is sent or uploaded. Sign in with `avery@demofirm.example` / `demo` (owner), or see "Demo accounts" on the sign-in page.

## What it does

The practice's bottleneck is qualified time, not demand. DROverview helps decide which work to take on and coordinates the work once it is accepted. Full description: [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md).

| Area | What you can do |
| --- | --- |
| **Sign in** | Each person (owner, staff, client) has their own account. |
| **Today** | What needs attention, grouped by due date, with **My work** and **Team** views. |
| **Intake** | Staff review intake questionnaires and recommend; the owner approves. |
| **Clients** | Prospects, active and archived engagements; quick add, CSV import, side drawer. |
| **Work** | Open steps by who acts next, and a day-by-day schedule the owner approves. |
| **Plan** | Which prospects to take on (exact optimization, HiGHS), value-based pricing, hiring comparison (Monte Carlo). |
| **Client portal** | Mobile-first: what the client owes, status and messages. |
| **Performance** | Estimates vs actual effort, waiting time, proposal outcomes. |

## Run it

Requires Node 20 or later.

```bash
npm install
```

```bash
npm run dev
```

Open the printed local URL and sign in (demo password `demo`). On Windows PowerShell run commands one at a time.

Start of every work session (shows what changed and what others are doing):

```bash
npm run context
```

## Test it

Unit, model and domain tests (known answers, independent oracle, workflow rules, color contrast):

```bash
npm run check
```

End-to-end journey in a real browser (needs a build and the preview server in another terminal):

```bash
npm run build && npm run preview
```

```bash
npm run e2e
```

## Firm branding

The firm's logo and name are in `brand/` (`logo.png`, `brand.json`). The app shows them in the sidebar, sign-in page and client portal. The shared claude.ai page is built without them (`npm run build:share`).

## Documentation

Start with [CLAUDE.md](CLAUDE.md) (how to work here) and [COLLABORATION.md](COLLABORATION.md) (two-person workflow and onboarding).

- [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md): purpose, client, what the app does, decisions in context
- [ROADMAP.md](ROADMAP.md): done, in progress (claims), next
- [CHANGELOG.md](CHANGELOG.md): what changed and why
- [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md): look, components, copy rules

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): structure, data flow, where things live
- [docs/MODELS.md](docs/MODELS.md): every model's formulation, assumptions, limits and validation
- [docs/DECISIONS.md](docs/DECISIONS.md): design and modeling decisions, with reasons
- [docs/SECURITY.md](docs/SECURITY.md): what the demo does and does not protect, and the gate before real data
