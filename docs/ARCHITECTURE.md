# Architecture

## Shape
A static single-page app (React 19 + TypeScript, built with Vite). It runs entirely in the browser so it can be hosted on GitHub Pages for the class demo. The optimization solver (HiGHS, MIT license) is compiled to WebAssembly and runs in a Web Worker, so the interface stays responsive while it solves.

```
src/models     pure math, no UI or domain imports (testable in Node)
src/domain     types, fictional seed, workflow state machine, data -> model inputs, Today list
src/app        store + persistence, solver worker/client, plan & schedule actions, shell
src/pages      screens: SignIn, Today, Clients, Work, Plan (+ Pricing, Screening, Reserve, Hiring),
               Performance, Settings, Portal
src/ui         design tokens (styles.css) and shared components
tests          models/ (known answers, oracle), domain/ (workflow, contrast), e2e/ (browser journey)
```

## Data flow
1. The **workspace** (`src/domain/types.ts`) holds people, skills, templates, clients, engagements, tasks, notifications, audit log, assumptions, scenarios and the last plan and schedule runs. Money is whole dollars, effort is minutes, dates are ISO strings. Unknown values are `null`.
2. Every change is a **pure function** in `src/domain/workflow.ts` or `src/app/planActions.ts` that takes the workspace and the acting account and returns a new workspace, or throws a `WorkflowError` with a message for the user. The store (`src/app/store.ts`) applies it, keeps one undo step, persists to `localStorage` and syncs other tabs.
3. `src/domain/planInputs.ts` is the only bridge from business data to the models: capacity lines (with a visible breakdown), candidates (expected contribution and hours by skill), commitments, and the schedule input (ready staff steps, daily availability, deadlines, locks; steps behind client actions are excluded with a reason).
4. The worker (`src/app/solver.worker.ts`) runs `solveSelection` / `baselineSelection` / `solveSchedule` and returns plain data. Results are stored with a hash of their inputs; when inputs change the result is shown as stale and hidden, never silently reused.

## Accounts and views
- Each person signs in to their own account: the owner (manager access), each staff member, and each client. In the demo, sign-in checks an email against fictional demo accounts with a shared demo password in the browser; see SECURITY.md for what a real deployment needs.
- Firm users switch between **My work** (only what they must act on, their own schedule row) and **Team** (everyone's open work). The owner also sees Clients, Plan and Performance; staff do not see firm economics.
- Clients only ever reach their own portal; the portal renders no fees, costs, other clients or staff workload.
- Permissions are enforced in the domain functions (not only hidden in the UI): for example staff cannot complete others' tasks, only the lead or owner can review a submission, and a client cannot act on another client's request. In a real deployment the same checks must run on the server.

## Scenarios
A scenario stores only overrides (engagement economics, people's hours, plan settings). `planView()` applies them to a copy of live data. Scenario runs are stored on the scenario; applying a plan is only allowed on live data with a current run.

## Performance
Measured with Playwright against the production build: Today renders about 35 ms after reload; the first plan (including starting the worker and loading the 4 MB WebAssembly solver) about 0.4 to 0.9 s, about 18 solver runs; a 10-day schedule proposal about 0.15 to 0.3 s. The solver is warmed on app start.

## Future pilot (not built)
Server API with authentication (password + MFA or SSO), per-record authorization, relational database with the same entities, encrypted document storage with short-lived links, real email through an approved provider, audit retention and backups. The models in `src/models` can run server-side unchanged.
