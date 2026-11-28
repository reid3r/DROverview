import { useState } from "react";
import { act, useStore, resetDemo, exportWorkspace } from "../app/store";
import { EditableNumber, money, hours, pct, Callout, CAN_DOWNLOAD } from "../ui/components";
import { SOURCE_LABEL } from "../domain/labels";
import { WorkflowError, audit, templateTotalMinutes } from "../domain/workflow";
import type { Employee, EngagementTemplate, Workspace } from "../domain/types";

const SUB = [
  { id: "team", label: "Team" },
  { id: "templates", label: "Templates" },
  { id: "assumptions", label: "Assumptions" },
  { id: "reminders", label: "Reminders" },
  { id: "model", label: "Model and validation" },
  { id: "audit", label: "Audit log" },
  { id: "data", label: "Data" },
];

export function SettingsPage({ route }: { route: string[] }) {
  const sub = route[1] ?? "team";
  const role = useStore((s) => s.role);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Team, templates and assumptions that every model reads. Most values can also be edited where you use them.</p>
        </div>
      </div>
      <nav className="subnav" aria-label="Settings sections">
        {SUB.map((s) => (
          <a key={s.id} href={`#/settings/${s.id}`} aria-current={sub === s.id ? "page" : undefined}>{s.label}</a>
        ))}
      </nav>
      {role.kind !== "manager" && sub !== "model" && <Callout>Only the owner can change settings. You can view them.</Callout>}
      {sub === "team" && <Team />}
      {sub === "templates" && <Templates />}
      {sub === "assumptions" && <Assumptions />}
      {sub === "reminders" && <Reminders />}
      {sub === "model" && <ModelDoc />}
      {sub === "audit" && <AuditLog />}
      {sub === "data" && <DataSection />}
    </div>
  );
}

function mgr(fn: (ws: Workspace) => Workspace): (ws: Workspace, role: { kind: string }) => Workspace {
  return (ws, role) => {
    if (role.kind !== "manager") throw new WorkflowError("Only the owner can change settings.");
    return fn(ws);
  };
}

function Team() {
  const ws = useStore((s) => s.ws);
  const upd = (id: string, patch: Partial<Employee>) => act(mgr((w) => audit({ ...w, employees: w.employees.map((e) => (e.id === id ? { ...e, ...patch } : e)) }, "Owner", "Edited team member", `${w.employees.find((e) => e.id === id)?.name}: ${Object.keys(patch).join(", ")}`)));
  const [offFor, setOffFor] = useState<string | null>(null);
  const [offDate, setOffDate] = useState("");
  const [offHours, setOffHours] = useState("8");
  return (
    <div className="card">
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Person</th>
              <th>Skills</th>
              <th className="num">Hours/week</th>
              <th className="num">Client-work share</th>
              <th className="num">Loaded cost/hour</th>
              <th>Time off</th>
            </tr>
          </thead>
          <tbody>
            {ws.employees.map((e) => (
              <tr key={e.id}>
                <td>
                  <div className="primary-cell">{e.name}</div>
                  <div className="sub">{e.role}</div>
                </td>
                <td>
                  <div className="row wrap" style={{ gap: 4 }}>
                    {ws.skills.map((s) => {
                      const has = e.skills.includes(s.id);
                      const ownerOnly = s.id === "signoff" && !e.isOwner;
                      return (
                        <label key={s.id} className={`tag ${has ? "accent" : ""}`} style={{ cursor: ownerOnly ? "not-allowed" : "pointer", opacity: ownerOnly ? 0.5 : 1 }} title={ownerOnly ? "Owner sign-off stays with the owner" : s.description}>
                          <input type="checkbox" className="sr-only" checked={has} disabled={ownerOnly} onChange={(ev) => upd(e.id, { skills: ev.target.checked ? [...e.skills, s.id] : e.skills.filter((x) => x !== s.id) })} />
                          {has ? "✓ " : ""}{s.name}
                        </label>
                      );
                    })}
                  </div>
                </td>
                <td className="num"><EditableNumber label={`${e.name} weekly hours`} value={e.weeklyHours} max={80} format={(v) => `${v} h`} onCommit={(v) => v !== null && upd(e.id, { weeklyHours: v })} /></td>
                <td className="num"><EditableNumber label={`${e.name} client-work share`} value={e.productiveShare} scale={100} max={100} format={(v) => pct(v)} onCommit={(v) => v !== null && upd(e.id, { productiveShare: v })} /></td>
                <td className="num"><EditableNumber label={`${e.name} loaded cost per hour`} value={e.loadedHourlyCost} format={(v) => money(v)} onCommit={(v) => v !== null && upd(e.id, { loadedHourlyCost: v })} /></td>
                <td className="small">
                  {e.timeOff.length ? e.timeOff.map((t) => `${t.date} (${t.hours} h)`).join(", ") : <span className="muted">None</span>}
                  {offFor === e.id ? (
                    <form className="row" style={{ marginTop: 6 }} onSubmit={(ev) => { ev.preventDefault(); const h = Number(offHours); if (offDate && h > 0) { upd(e.id, { timeOff: [...e.timeOff, { date: offDate, hours: h }] }); setOffFor(null); } }}>
                      <input type="date" className="input compact" aria-label="Date off" value={offDate} onChange={(ev) => setOffDate(ev.target.value)} style={{ width: 150 }} />
                      <input className="input compact" aria-label="Hours off" value={offHours} onChange={(ev) => setOffHours(ev.target.value)} style={{ width: 56 }} />
                      <button className="btn sm" type="submit">Add</button>
                    </form>
                  ) : (
                    <div><button className="btn sm ghost" onClick={() => setOffFor(e.id)}>Add time off</button>{e.timeOff.length > 0 && <button className="btn sm ghost" onClick={() => upd(e.id, { timeOff: [] })}>Clear</button>}</div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="drawer-foot">
        <span className="small muted">Client-work share is the part of paid time available for client work (the rest is admin, training, running the firm). Loaded cost is salary plus benefits per hour; it is used only when you choose to subtract labor cost, and in pricing. All figures are fictional.</span>
      </div>
    </div>
  );
}

function Templates() {
  const ws = useStore((s) => s.ws);
  const [openId, setOpenId] = useState<string | null>(ws.templates[0]?.id ?? null);
  const tpl = ws.templates.find((t) => t.id === openId);
  const save = (next: EngagementTemplate, what: string) =>
    act(mgr((w) => audit({ ...w, templates: w.templates.map((t) => (t.id === next.id ? { ...next, version: t.version + 1 } : t)) }, "Owner", "Edited template", `${next.name}: ${what} (new version)`)), { success: "Template saved as a new version. Existing engagements keep their steps." });
  const clone = (t: EngagementTemplate) =>
    act(mgr((w) => ({ ...w, templates: [...w.templates, { ...structuredClone(t), id: `tpl-${Date.now().toString(36)}`, name: `${t.name} (copy)`, version: 1, serviceType: t.serviceType, source: "owner" }] })), { success: "Template copied." });
  return (
    <div className="grid-main-side" style={{ gridTemplateColumns: "280px minmax(0,1fr)" }}>
      <div className="card">
        <div className="list">
          {ws.templates.map((t) => (
            <button key={t.id} className="list-item" aria-current={t.id === openId} onClick={() => setOpenId(t.id)} style={t.id === openId ? { background: "var(--accent-soft)" } : undefined}>
              <div>
                <div className="title">{t.name}</div>
                <div className="meta">{hours(templateTotalMinutes(t) / 60)} · v{t.version} · {t.tasks.length} steps</div>
              </div>
            </button>
          ))}
        </div>
      </div>
      {tpl && (
        <div className="card">
          <div className="card-pad row wrap">
            <div style={{ flex: 1 }}>
              <h2>{tpl.name}</h2>
              <p className="small muted">{tpl.description} Default fee {money(tpl.defaultFee)} · {SOURCE_LABEL[tpl.source]}.</p>
            </div>
            <button className="btn" onClick={() => clone(tpl)}>Copy template</button>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Step</th>
                <th>Who</th>
                <th className="num">Estimate</th>
                <th>Scales with total?</th>
                <th>After</th>
              </tr>
            </thead>
            <tbody>
              {tpl.tasks.map((t, i) => (
                <tr key={t.key}>
                  <td>{t.name}</td>
                  <td>
                    {t.actor === "client" ? (
                      <span className="small muted">Client ({t.request?.kind})</span>
                    ) : (
                      <select className="input compact" aria-label={`${t.name} skill`} value={t.skill ?? ""} onChange={(ev) => save({ ...tpl, tasks: tpl.tasks.map((x, k) => (k === i ? { ...x, skill: ev.target.value } : x)) }, `${t.name} skill`)}>
                        {ws.skills.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="num">
                    {t.actor === "staff" ? <EditableNumber label={`${t.name} minutes`} value={t.minutes} format={(v) => `${v} min`} onCommit={(v) => v !== null && save({ ...tpl, tasks: tpl.tasks.map((x, k) => (k === i ? { ...x, minutes: Math.round(v) } : x)) }, `${t.name} estimate`)} /> : <span className="muted">–</span>}
                  </td>
                  <td>
                    {t.actor === "staff" ? (
                      <label className="row small"><input type="checkbox" checked={!t.fixed} onChange={(ev) => save({ ...tpl, tasks: tpl.tasks.map((x, k) => (k === i ? { ...x, fixed: !ev.target.checked } : x)) }, `${t.name} scaling`)} /> {t.fixed ? "Fixed" : "Scales"}</label>
                    ) : <span className="muted small">–</span>}
                  </td>
                  <td className="small muted">{t.dependsOn.map((d) => tpl.tasks.find((x) => x.key === d)?.name).join(", ") || "Start"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="drawer-foot">
            <span className="small muted">When you change an engagement's total hours, steps marked "Scales" grow or shrink proportionally and fixed steps stay as they are. Templates are fictional starting points; they do not describe a real firm's process.</span>
          </div>
        </div>
      )}
    </div>
  );
}

function Assumptions() {
  const ws = useStore((s) => s.ws);
  return (
    <div className="card">
      <table className="table">
        <thead>
          <tr>
            <th>Assumption</th>
            <th className="num">Value</th>
            <th>Source</th>
            <th>How it is used</th>
          </tr>
        </thead>
        <tbody>
          {ws.assumptions.map((a) => (
            <tr key={a.key}>
              <td>{a.label}</td>
              <td className="num">{a.unit === "share" ? pct(a.value) : a.unit === "n/a" ? "–" : a.unit === "owner to confirm" ? <span className="muted">Owner to confirm</span> : `${a.value} ${a.unit}`}</td>
              <td><span className={`tag ${a.source === "interview" ? "warning" : a.source === "synthetic" ? "" : "accent"}`}>{SOURCE_LABEL[a.source]}</span></td>
              <td className="small muted">{a.notes}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="drawer-foot">
        <span className="small muted">Every number a model uses is editable where it is used (fees, hours, chances, capacity). Values marked for the owner to confirm are context only and are never applied automatically to fees or recommendations.</span>
      </div>
    </div>
  );
}

function Reminders() {
  const ws = useStore((s) => s.ws);
  const r = ws.reminders;
  const upd = (patch: Partial<typeof r>) => act(mgr((w) => ({ ...w, reminders: { ...w.reminders, ...patch } })), { success: "Saved." });
  return (
    <div className="card card-pad stack" style={{ maxWidth: 640 }}>
      <h2>Client reminders</h2>
      <p className="small muted">Reminders are event-driven: only for open client requests, never daily, and they stop when the client responds. In the demo they are logged as simulated messages and nothing is sent.</p>
      <dl className="kv" style={{ gridTemplateColumns: "1fr auto" }}>
        <dt>First reminder after</dt>
        <dd><EditableNumber label="First reminder after working days" value={r.firstAfterDays} min={1} max={30} format={(v) => `${v} working days`} onCommit={(v) => v !== null && upd({ firstAfterDays: Math.round(v) })} /></dd>
        <dt>Then every</dt>
        <dd><EditableNumber label="Reminder interval working days" value={r.everyDays} min={1} max={30} format={(v) => `${v} working days`} onCommit={(v) => v !== null && upd({ everyDays: Math.round(v) })} /></dd>
        <dt>At most</dt>
        <dd><EditableNumber label="Maximum reminders" value={r.maxReminders} min={0} max={10} format={(v) => `${v} reminders`} onCommit={(v) => v !== null && upd({ maxReminders: Math.round(v) })} /></dd>
      </dl>
    </div>
  );
}

function AuditLog() {
  const ws = useStore((s) => s.ws);
  return (
    <div className="card">
      <table className="table">
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>What</th>
          </tr>
        </thead>
        <tbody>
          {ws.audit.slice(0, 200).map((a) => (
            <tr key={a.id}>
              <td className="small nowrap">{a.at.slice(0, 10)} {a.at.slice(11, 16)}</td>
              <td className="small">{a.actor}</td>
              <td className="small"><strong>{a.action}</strong> · {a.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DataSection() {
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([exportWorkspace()], { type: "application/json" }));
    a.download = "droverview-demo.json";
    a.click();
  };
  return (
    <div className="card card-pad stack" style={{ maxWidth: 640 }}>
      <h2>Demo data</h2>
      <p className="small">Everything is stored only in this browser. No data leaves your device, and the demo has no accounts. Do not enter real client information.</p>
      <div className="row">
        {CAN_DOWNLOAD && <button className="btn" onClick={download}>Export as JSON</button>}
        <button className="btn danger" onClick={() => resetDemo()}>Reset demo data</button>
      </div>
      <p className="hint">A pilot with real clients needs sign-in, server-side permissions for every record, encrypted document storage, backups and an independent security and professional review first. See the project documentation.</p>
    </div>
  );
}

function ModelDoc() {
  return (
    <div className="stack-lg" style={{ maxWidth: 920 }}>
      <div className="card card-pad stack">
        <h2>Engagement selection (mixed-integer program)</h2>
        <p className="small"><strong>Objective:</strong> maximize Σ<sub>i</sub> v<sub>i</sub> x<sub>i</sub> (minus Σ c<sub>r</sub> z<sub>isr</sub> if labor cost is subtracted), where v<sub>i</sub> = chance × (fee − direct costs).</p>
        <p className="small"><strong>Decisions:</strong> x<sub>i</sub> ∈ {"{0,1}"} take on prospect i; z<sub>isr</sub> ≥ 0 hours of skill s for engagement i done by person r.</p>
        <p className="small"><strong>Constraints:</strong> Σ<sub>r qualified for s</sub> z<sub>isr</sub> = a<sub>is</sub> x<sub>i</sub>; Σ<sub>i,s</sub> z<sub>isr</sub> ≤ H<sub>r</sub>; x<sub>i</sub> = 1 for active engagements and required prospects; x<sub>i</sub> = 0 for ineligible or excluded ones; Σ<sub>i in offer group</sub> x<sub>i</sub> ≤ 1.</p>
        <p className="small"><strong>Solver:</strong> HiGHS (open source, MIT) compiled to WebAssembly, run in a background worker, exact optimality gap 0. Ties broken by fewest hours; hours then placed on the least costly qualified people. Explanations re-solve with each prospect flipped and compute the minimum extra hours needed to add it.</p>
        <p className="small muted"><strong>Limits:</strong> hours are horizon totals (not day by day); hours of one skill may be split between qualified people; chance of signing scales value but hours are reserved in full; active engagements' remaining work is assumed to fall inside the horizon.</p>
      </div>
      <div className="card card-pad stack">
        <h2>Day-level schedule (mixed-integer program)</h2>
        <p className="small">Each ready step gets one qualified owner (binary), hours per person per day (continuous) and a completion day (binary, monotone). Daily availability, release dates, hard deadlines, locked and in-progress assignments, and precedence (a step starts the working day after its predecessor finishes) are enforced. Objective, in order of weight: hours left unfinished, open step-days (finish sooner), reassignments, labor cost. If deadlines cannot all be met, a repair run relaxes them with a lateness penalty and reports which steps would be late.</p>
      </div>
      <div className="card card-pad stack">
        <h2>Other models</h2>
        <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
          <li><strong>Pricing:</strong> fully loaded cost = Σ hours × loaded rate + direct expenses + overhead per hour × hours; floor = full cost ÷ (1 − margin). Contribution and fully loaded profit are shown separately.</li>
          <li><strong>Screening:</strong> decision tree with rollback; maximin and minimax regret when probabilities are not trusted.</li>
          <li><strong>Capacity reserve:</strong> newsvendor over discrete demand, exact enumeration of every whole hour, smallest Q on ties, critical-ratio cross-check.</li>
          <li><strong>Hiring:</strong> seeded Monte Carlo with common random numbers across options, P10/P50/P90, standard error.</li>
        </ul>
      </div>
      <div className="card card-pad stack">
        <h2>Validation</h2>
        <p className="small">Before any model was connected to the interface it was checked against known answers. Run <code>npm test</code> to reproduce.</p>
        <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>Selection fixture (owner 12 h, staff 20 h; A, B, C, D): B + C optimal at $5,800 using (12, 20); all 16 subsets enumerated; forcing A gives A + D at $4,400; owner 14 h gives A + B at $6,600.</li>
          <li>Greedy failure: value-per-hour greedy picks A ($9), the optimum is B + C ($14).</li>
          <li>60 random qualification-aware instances agree with an independent brute-force and max-flow oracle that does not use the solver.</li>
          <li>Edge cases: equal capacity, zero hours, negative values, NaN rejected, ties reported, empty input, ineligible and excluded prospects, commitments above capacity (infeasible with exact shortfall), offer groups, owner-only work.</li>
          <li>Schedule: preparation to E2 and review to E1 with review after preparation; infeasible when the reviewer has no time; no double booking; cycles and unqualified steps rejected; locks kept; carry-over; a 24-step instance verified by an independent constraint checker.</li>
          <li>Pricing $600 at 25% → $800; decision tree EV $300 vs $120; newsvendor Q = 20 and 30 tie at $10, choose 20; simulation reproducible, zero-variance case equals hand calculation, identical options differ by exactly zero.</li>
        </ul>
      </div>
    </div>
  );
}
