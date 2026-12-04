# Project context

The single place to understand what DROverview is, who it is for, and why it works the way it does. Detailed references: `docs/ARCHITECTURE.md` (code structure), `docs/MODELS.md` (math and validation), `docs/DECISIONS.md` (decision log), `docs/SECURITY.md`, `DESIGN_SYSTEM.md`.

## 1. Why this exists

- **Course:** Johns Hopkins Carey Business School, Business Analytics group project (20% of the grade). The team interviews a manager, frames the core analytics problem, builds a decision tool (web app) the interviewee could actually use, and presents for 10 to 12 minutes. The solution must use at least one course method: optimization, risk modeling or Monte Carlo simulation. Presentation is graded equally on thoroughness, choice of methodology, clarity and style.
- **Client:** DR Tax & Financial Advisors, LLC (Baltimore), a CPA firm doing tax planning, tax return preparation, and investment and retirement guidance. The owner is a CPA who also teaches the course. Website: drtaxandfinancial.cpa.
- **Repository owner:** reid3r. A second collaborator was added in November 2026. Each works through their own Claude.

## 2. What we learned from the owner (paraphrased; transcript stays in `private/`)

- Demand is not the main problem; **qualified time is**. Staff capacity limits growth most, and hiring is expensive.
- **Advisory and tax strategy work earns several times more per hour than compliance**, but compliance is a steady entry point and builds trust. Advisory income is more variable.
- Most clients are repeat clients; the firm wants steady organic growth.
- An existing **intake questionnaire** screens prospects (returns filed, income, income sources, employees, assets, recent and upcoming transactions, current tax strategy, current CPA and how often they talk, biggest goal). Roughly a third of inquiries are not a good fit, and the questionnaire already catches many of them.
- **Who does what (follow-up answers):** employees analyze the intake questionnaire and recommend to the owner for approval. Employees draft tax planning strategies and prepare returns, then submit them to the owner for final review and approval. In short, staff do the work and the owner approves.
- **Owner's screening rule:** he will turn down an otherwise profitable client with a volatile history with other CPAs or strategists who did not take earlier recommendations seriously.
- He is conservative about regulatory and reputational risk, wants fairer pricing for mixed engagements, and prices strategy work by the value it creates for the client.
- Engagements drag when clients communicate slowly or are disorganized; email handoffs leave both sides waiting. He wants a shared live view of who owes what next, with useful reminders.

## 3. The thesis

Qualified time is the bottleneck. The app helps decide **which work to take on** (real optimization), **who does it when** (schedule), and keeps **owner, staff and clients on one shared workflow** so less time is lost waiting.

## 4. What the app does today

- **Sign-in:** email and password per person (owner, each staff member, each client). Demo password is `demo`; demo emails are listed under "Demo accounts" on the sign-in page. In the static demo this is not real security.
- **Today:** what needs attention, grouped by when it is due (Overdue, Today, Next 5 working days, Later), each tagged (Review, Deadline, Intake, Unassigned, Your task, Waiting on client). Owner decisions sit in a separate Decisions panel. Every firm user switches between **My work** and **Team**.
- **Intake (staff page; owner sees it in the client drawer):** form answers only, plus two boxes the reviewer ticks from the conversation (changed advisors often; did not act on earlier advice). Staff recommend take on, more info or decline; the owner approves or sends back with a note. Approval sets whether the plan may consider the prospect.
- **Clients:** prospects, active and archived engagements; quick add, CSV import with preview, bulk actions, side drawer. Prospects have no workflow; steps appear when the client signs.
- **Work:** open steps by who acts next; a day-by-day schedule proposal (second optimization) the owner approves selectively. Client submissions are reviewed by the engagement lead or owner; only acceptance unlocks the next step.
- **Plan:** "Which prospects" (the optimizer: best mix that fits each person's skills and hours, current clients protected, compared with first come, first served, what-ifs that never touch current data), **Pricing** (value-based fixed fee from estimated client tax savings, never below cost), **Hiring** (Monte Carlo comparison of hire options).
- **Client portal (mobile-first):** what the client owes, status of each step, messages. No fees or other clients.
- **Performance:** estimate vs actual effort, client vs internal waiting, proposals signed and declined (acceptance rate after 5 decisions).
- **Settings:** team and skills, templates, assumptions, reminders, technical model description, audit log, data reset.

## 5. Demo data and the demo story

All clients, staff, fees and hours are fictional (owner "Avery Morgan", staff Priya Shah, Marcus Lee, Jo Kim). Fees are sized for higher-wealth clients (strategy plans about $12k to $32k). With the default 3-week planning period, **staff preparation time (Marcus) limits the plan**; the optimal mix is worth $150,445 against $135,735 for first come, first served, and leaves out Harbor Yoga, which would need 8.4 more of Marcus's hours. The browser test checks that number, so if you change seed data, update `tests/e2e/journey.mjs` and say why in the changelog.

## 6. Technology

React 19 + TypeScript, Vite, HiGHS (MIT) WebAssembly solver in a Web Worker, Vitest, Playwright (library, via `tests/e2e/journey.mjs`). Static site; data lives in the visitor's browser (`localStorage`). Node 20 or later.

- `npm run dev`: local app
- `npm run check`: type check and unit tests
- `npm run build && npm run preview`, then `npm run e2e`: browser journey
- `npm run build:share`: unbranded build for the private claude.ai link
- `npm run context`: session briefing (branches, recent work, claims)

## 7. Hosting

- A private claude.ai page (link known to the repository owner) is updated from `npm run build:share`. It carries no firm logo or name and hides file exports, because that host blocks downloads.
- No public deployment. A real pilot needs a server with real authentication first (`docs/SECURITY.md`).

## 8. Things the owner (David) has not confirmed yet

Real fee ranges, staff skills and hours, which steps need his approval, whether steps have their own deadlines or only a final one, typical effort per engagement type, and whether the screening rule should have a numeric threshold.

## 9. The person's preferences (from conversations)

Wants a real working product, not a mockup; honest math; no invented numbers; minimal on-screen text; plain words; visible editable fields; white light theme with a theme switch; the firm's logo and website look (Roboto, blue #1C67A4, logo green); a normal sign-in page. Dislikes jargon ("Monte Carlo", "solver runs") and explanations that read as AI-written.
