# DROverview

Decision support and connected workflow for a small tax and advisory practice. Built for a Johns Hopkins Carey Business School Business Analytics group project.

**This is a demo with fictional data.** No real client, fee, staff member or firm figure is in this repository. Nothing is sent or uploaded.

## What it does

The practice's bottleneck is not demand but qualified time, above all the owner's. DROverview helps decide which work to take on and coordinates the work once it is accepted.

| Area | What you can do |
| --- | --- |
| **Sign in** | Every person has their own account: the owner, each staff member, and each client. |
| **Today** | One prioritized list of what needs action, with **My work** and **Team** views for every firm user. |
| **Clients** | Searchable table of prospects, active and archived engagements. Quick add, CSV import with preview, bulk actions, side drawer to edit fee, chance, effort and eligibility. |
| **Plan** | Exact optimization (mixed-integer program, HiGHS solver) of which prospects to take on, by qualification, with existing commitments protected. Comparison with a first-come baseline, explanations by re-solving, scenarios that never touch live data, approval before anything changes. Sub-views: pricing, screening decision tree, capacity reserve (newsvendor), hiring (Monte Carlo). |
| **Work** | Open steps by who acts next, and a day-level schedule (second MILP) that respects skills, availability, order and deadlines. Managers approve proposals selectively. |
| **Client portal** | Mobile-first. The client sees only what they owe, status and messages. Submissions go to staff review, and only acceptance unlocks the next step. |
| **Performance** | Estimate vs actual effort and where elapsed time goes (client waiting vs internal waiting). Hidden when there is too little data. |

## Run it

Requires Node 20 or later.

```bash
npm install
```

```bash
npm run dev
```

Open the printed local URL. Choose an account on the sign-in screen (demo accounts have no passwords).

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

## Firm branding (local only)

Put the firm's logo at `private/brand/logo.png` and its name in `private/brand/brand.json` (`{ "name": "...", "short": "..." }`). The folder is git-ignored; the app shows the logo and name when it is present and a neutral mark otherwise.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): structure, data flow, where things live
- [docs/MODELS.md](docs/MODELS.md): every model's formulation, assumptions, limits and validation
- [docs/DECISIONS.md](docs/DECISIONS.md): design and modeling decisions, with reasons
- [docs/SECURITY.md](docs/SECURITY.md): what the demo does and does not protect, and the gate before real data
- [docs/STATUS.md](docs/STATUS.md): progress, test results, known gaps, next steps
- [AGENTS.md](AGENTS.md): rules for coding agents working in this repository
