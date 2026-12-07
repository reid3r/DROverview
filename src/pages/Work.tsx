import { useMemo, useState, useCallback, useEffect, Fragment } from "react";
import { act, useStore } from "../app/store";
import { accountable, startTask, completeTask, flagBlocked, unblock, assignTask, reviewAccept, reviewReturn, sendReminder, reminderStatus } from "../domain/workflow";
import { runScheduleAction, applySchedule, scheduleHash } from "../app/planActions";
import { TASK_STATE_LABEL, stateClass } from "../domain/labels";
import { fmtDate, relDay, workdaysBetween } from "../domain/dates";
import { dailyCapacity } from "../domain/planInputs";
import { Drawer, Icon, hours, go, Callout, Empty, Spinner, plural } from "../ui/components";
import type { Task, Workspace, Role } from "../domain/types";

type Filter = "all" | "mine" | "due" | "waiting" | "unassigned";

const GROUPS: { id: string; label: string; states: Task["state"][]; hint: string }[] = [
  { id: "review", label: "Needs review", states: ["in-review"], hint: "" },
  { id: "blocked", label: "Blocked", states: ["blocked"], hint: "" },
  { id: "progress", label: "In progress", states: ["in-progress"], hint: "" },
  { id: "ready", label: "Ready", states: ["ready"], hint: "" },
  { id: "client", label: "Waiting on client", states: ["waiting-client"], hint: "" },
];

export function WorkPage({ route }: { route: string[] }) {
  const ws = useStore((s) => s.ws);
  const role = useStore((s) => s.role);
  const tab: "tasks" | "schedule" = route[1] === "schedule" ? "schedule" : "tasks";
  const scope = useStore((s) => s.scope);
  const [filter, setFilter] = useState<Filter>(scope === "mine" ? "mine" : "all");
  useEffect(() => setFilter(scope === "mine" ? "mine" : "all"), [scope]);
  const openId = tab === "schedule" ? route[2] ?? null : route[1] ?? null;
  const close = useCallback(() => go(tab === "schedule" ? "work/schedule" : "work"), [tab]);
  const open = openId ? ws.tasks.find((t) => t.id === openId) : null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Work</h1>
        </div>
      </div>
      <nav className="subnav" aria-label="Work views">
        <a href="#/work" aria-current={tab === "tasks" ? "page" : undefined}>Tasks</a>
        <a href="#/work/schedule" aria-current={tab === "schedule" ? "page" : undefined}>Schedule</a>
      </nav>
      {tab === "tasks" ? <TaskList ws={ws} role={role} filter={filter} setFilter={setFilter} /> : <ScheduleView ws={ws} role={role} onlyMe={scope === "mine"} />}
      {open && <TaskDrawer ws={ws} role={role} t={open} onClose={close} />}
    </div>
  );
}

function clientOf(ws: Workspace, t: Task) {
  const e = ws.engagements.find((x) => x.id === t.engagementId);
  return { e, c: ws.clients.find((x) => x.id === e?.clientId) };
}

function TaskList({ ws, role, filter, setFilter }: { ws: Workspace; role: Role; filter: Filter; setFilter: (f: Filter) => void }) {
  const me = role.kind !== "client" ? role.employeeId : null;
  const dueOf = (t: Task) => t.dueDate ?? ws.engagements.find((e) => e.id === t.engagementId)?.dueDate ?? null;
  const active = new Set(ws.engagements.filter((e) => e.stage === "active").map((e) => e.id));
  const tasks = ws.tasks.filter((t) => active.has(t.engagementId) && !["done", "canceled", "not-ready"].includes(t.state));
  const filtered = tasks.filter((t) => {
    const who = accountable(ws, t);
    switch (filter) {
      case "mine":
        return who.id === me;
      case "due":
        return !!dueOf(t) && workdaysBetween(ws.today, dueOf(t)!) <= 3;
      case "waiting":
        return t.state === "waiting-client";
      case "unassigned":
        return t.actor === "staff" && !t.assigneeId && t.state !== "in-review";
      default:
        return true;
    }
  });
  const counts: Record<Filter, number> = {
    all: tasks.length,
    mine: tasks.filter((t) => accountable(ws, t).id === me).length,
    due: tasks.filter((t) => dueOf(t) && workdaysBetween(ws.today, dueOf(t)!) <= 3).length,
    waiting: tasks.filter((t) => t.state === "waiting-client").length,
    unassigned: tasks.filter((t) => t.actor === "staff" && !t.assigneeId && t.state !== "in-review").length,
  };
  const labels: Record<Filter, string> = { all: "All open", mine: "Mine", due: "Due in 3 days", waiting: "Waiting on client", unassigned: "Unassigned" };

  return (
    <div className="card">
      <div className="toolbar">
        <div className="seg" role="group" aria-label="Quick filters">
          {(Object.keys(labels) as Filter[]).map((f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {labels[f]} <span className="muted">{counts[f]}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Step</th>
              <th>Next actor</th>
              <th className="num">Estimate</th>
              <th>Engagement due</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={4}>
                  <Empty title="Nothing in this view">{filter === "mine" ? "You have no open steps. Check Ready work or ask your manager." : "Try another filter."}</Empty>
                </td>
              </tr>
            )}
            {GROUPS.map((g) => {
              const items = filtered.filter((t) => g.states.includes(t.state)).sort((a, b) => (dueOf(a) ?? "9") < (dueOf(b) ?? "9") ? -1 : 1);
              if (!items.length) return null;
              return (
                <Fragment key={g.id}>
                  <tr className="group-row">
                    <td colSpan={4}>
                      {g.label} · {items.length}
                      {g.hint && <span className="muted" style={{ fontWeight: 500 }}> · {g.hint}</span>}
                    </td>
                  </tr>
                  {items.map((t) => {
                    const who = accountable(ws, t);
                    const { c } = clientOf(ws, t);
                    const overdue = dueOf(t) && dueOf(t)! < ws.today;
                    return (
                      <tr key={t.id} className="clickable" tabIndex={0} onClick={() => go(`work/${t.id}`)} onKeyDown={(ev) => ev.key === "Enter" && go(`work/${t.id}`)}>
                        <td>
                          <div className="primary-cell">{t.name}</div>
                          <div className="sub">{c?.name}</div>
                        </td>
                        <td>
                          <span className={`status ${stateClass(t.state, who.kind === "owner")}`}>{who.label || "Unassigned"}</span>
                          {who.kind === "unassigned" && <span className="tag warning" style={{ marginLeft: 6 }}>No owner</span>}
                        </td>
                        <td className="num">{t.actor === "staff" ? hours(t.estimateMinutes / 60) : <span className="muted">–</span>}</td>
                        <td className="small">
                          {dueOf(t) ? (
                            <span className={overdue ? "delta-down" : undefined}>
                              {fmtDate(dueOf(t))} <span className="muted">({relDay(ws.today, dueOf(t))})</span>
                            </span>
                          ) : (
                            <span className="muted">Not set</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Hours as people read them: minutes under an hour, "under 1 min" for genuine tiny allocations. */
export function fmtWork(h: number): string {
  if (!(h > 0)) return "0 h";
  if (h < 1 / 60) return "under 1 min";
  if (h < 1) return `${Math.round(h * 60)} min`;
  return `${Math.round(h * 10) / 10} h`;
}

type Stage = "prep" | "review" | "owner" | "other";
const stageOf = (skill: string | null | undefined): Stage =>
  skill === "prep" ? "prep" : skill === "review" ? "review" : skill === "signoff" || skill === "advisory" ? "owner" : "other";
const STAGE_LABEL: Record<Stage, string> = { prep: "Preparation", review: "Technical review", owner: "Owner step", other: "Admin and planning" };

function ScheduleView({ ws, role, onlyMe }: { ws: Workspace; role: Role; onlyMe: boolean }) {
  const busy = useStore((s) => !!s.busy.schedule);
  const run = ws.lastSchedule;
  const hash = useMemo(() => scheduleHash(ws), [ws]);
  const stale = !!run && run.inputHash !== hash;
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const narrow = typeof window !== "undefined" && window.matchMedia?.("(max-width: 760px)").matches;
  const [view, setView] = useState<"week" | "list">(narrow ? "list" : "week");
  const [week, setWeek] = useState(0);
  const me = role.kind !== "client" ? role.employeeId : null;
  const [person, setPerson] = useState<string>(onlyMe && me ? me : "all");
  useEffect(() => setPerson(onlyMe && me ? me : "all"), [onlyMe, me]);
  const [selected, setSelected] = useState<string | null>(null);
  const [hideEmpty, setHideEmpty] = useState(true);

  const taskOf = (id: string) => ws.tasks.find((x) => x.id === id);
  const clientName = (id: string) => {
    const t = taskOf(id);
    return t ? clientOf(ws, t).c?.name ?? "" : "";
  };
  const empName = (id: string | null) => ws.employees.find((e) => e.id === id)?.name ?? "Unassigned";
  const days = run?.days ?? [];
  const weeks = Math.max(1, Math.ceil(days.length / 5));
  const wk = Math.min(week, weeks - 1);
  const weekDays = days.slice(wk * 5, wk * 5 + 5);
  const weekIdx = weekDays.map((_, i) => wk * 5 + i);
  const employees = ws.employees.filter((e) => e.active && (person === "all" || e.id === person));
  const changes = run ? run.plans.filter((p) => p.assignee && taskOf(p.id)?.assigneeId !== p.assignee) : [];
  const approveIds = run ? run.plans.filter((p) => !skip.has(p.id)).map((p) => p.id) : [];
  const valid = !!run && run.status === "optimal";
  const capOf = (empId: string, i: number) => {
    const l = run?.load.find((x) => x.id === empId);
    if (l?.capacityByDay) return l.capacityByDay[i] ?? 0;
    const e = ws.employees.find((x) => x.id === empId);
    return e ? dailyCapacity(e, days[i], ws.plan.reserveShare) : 0;
  };
  const usedOf = (empId: string, i: number) => run?.load.find((x) => x.id === empId)?.byDay[i] ?? 0;
  const itemsOf = (empId: string, i: number) => (run ? run.plans.filter((p) => p.assignee === empId && p.hoursByDay[i] > 0) : []);
  const offReason = (empId: string, d: string) => {
    const e = ws.employees.find((x) => x.id === empId);
    if (!e) return "Off";
    return e.timeOff.some((t) => t.date === d) ? "Time off" : "Not a working day";
  };
  const lateIssues = run ? run.issues.filter((i) => i.kind === "deadline") : [];
  const selTask = selected ? taskOf(selected) : null;
  const chain = selTask ? ws.tasks.filter((t) => t.engagementId === selTask.engagementId && t.state !== "canceled") : [];

  const Block = ({ p, i }: { p: NonNullable<typeof run>["plans"][number]; i: number }) => {
    const t = taskOf(p.id);
    const stage = stageOf(t?.skill);
    const first = p.hoursByDay.findIndex((h) => h > 0);
    const note = p.finishDay === i ? "Finishes" : i === first && first !== -1 && (p.finishDay === null || p.finishDay > i) ? "Starts" : "Continues";
    return (
      <button
        type="button"
        className={`sblock ${stage} ${p.lateDays > 0 || p.pastDue ? "late" : ""} ${selected === p.id ? "sel" : ""}`}
        onClick={() => setSelected(selected === p.id ? null : p.id)}
        aria-pressed={selected === p.id}
        aria-label={`${clientName(p.id)}, ${t?.name}, ${fmtWork(p.hoursByDay[i])}, ${note.toLowerCase()}`}
      >
        <span className="sb-client">{clientName(p.id)}</span>
        <span className="sb-task">{t?.name}</span>
        <span className="sb-meta">
          <strong>{fmtWork(p.hoursByDay[i])}</strong> · {note}
          {p.pastDue ? " · past due" : p.lateDays > 0 ? " · late" : t?.dueDate && p.finishDay === i ? ` · due ${new Date(`${t.dueDate}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" })}` : ""}
        </span>
      </button>
    );
  };

  const Bar = ({ used, cap }: { used: number; cap: number }) => (
    <span className="ubar" aria-hidden="true">
      <span style={{ width: `${cap > 0 ? Math.min(100, (used / cap) * 100) : 0}%` }} className={used > cap + 1e-6 ? "over" : ""} />
    </span>
  );

  return (
    <div className="stack-lg">
      <div className="card card-pad">
        <div className="row wrap" style={{ alignItems: "center" }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <h2>Schedule</h2>
            <p className="small muted" style={{ margin: "4px 0 0" }}>
              {days.length ? `${fmtDate(days[0], true)} to ${fmtDate(days[days.length - 1], true)} · ${days.length} working days · hours after the ${Math.round(ws.plan.reserveShare * 100)}% reserve` : "Next 10 working days"}
            </p>
          </div>
          {role.kind === "manager" && (
            <button className="btn primary" onClick={() => { setSkip(new Set()); runScheduleAction(); }} disabled={busy}>
              {busy ? <Spinner /> : <Icon name="play" size={16} />} {run && !stale ? "Propose again" : "Propose schedule"}
            </button>
          )}
        </div>
      </div>

      {!run && <Callout>No proposal yet. Propose a schedule to see who does what each day.</Callout>}
      {run && stale && <Callout kind="warning">Work changed since this proposal at {run.at.slice(11, 16)}. Propose again before approving.</Callout>}
      {run && !stale && (
        <Callout kind={valid ? (run.appliedAt ? "accent" : "accent") : "danger"}>
          <strong>{valid ? (run.appliedAt ? (run.partial ? "Partly approved." : "Approved.") : "Proposal ready.") : run.status === "infeasible" && run.plans.length ? "Deadlines at risk." : "No valid schedule."}</strong>{" "}
          {run.message}
          {run.blocked.length > 0 && ` ${plural(run.blocked.length, "step")} waiting on a client or an earlier step ${run.blocked.length === 1 ? "is" : "are"} not in this proposal, so it covers ready work only.`}
          {run.appliedAt && run.partial && " Some proposed changes were not approved, so this mix has not been checked. Propose again to check it."}
          {run.appliedAt && !run.partial && ` Approved at ${run.appliedAt.slice(11, 16)}.`}
        </Callout>
      )}

      {run && !stale && lateIssues.length > 0 && (
        <div className="card card-pad stack">
          <h2>Deadlines</h2>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {lateIssues.map((i, k) => <li key={k}>{i.message}</li>)}
          </ul>
        </div>
      )}

      {run && !stale && run.plans.length > 0 && (
        <div className="card">
          <div className="sched-bar">
            <div className="seg" role="group" aria-label="View">
              <button type="button" className={view === "week" ? "on" : ""} aria-pressed={view === "week"} onClick={() => setView("week")}>Week</button>
              <button type="button" className={view === "list" ? "on" : ""} aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
            </div>
            <label className="small">
              <span className="sr-only">Person</span>
              <select value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Person">
                <option value="all">Whole team</option>
                {ws.employees.filter((e) => e.active).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </label>
            {view === "week" ? (
              <div className="row" style={{ gap: 6, marginLeft: "auto" }}>
                <button type="button" className="btn" onClick={() => setWeek(Math.max(0, wk - 1))} disabled={wk === 0} aria-label="Previous week">‹</button>
                <span className="small" style={{ minWidth: 150, textAlign: "center" }}>{weekDays.length ? `${fmtDate(weekDays[0])} to ${fmtDate(weekDays[weekDays.length - 1])}` : ""}</span>
                <button type="button" className="btn" onClick={() => setWeek(Math.min(weeks - 1, wk + 1))} disabled={wk >= weeks - 1} aria-label="Next week">›</button>
              </div>
            ) : (
              <label className="small row" style={{ gap: 6, marginLeft: "auto" }}>
                <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} /> Hide days with no work
              </label>
            )}
          </div>
          <div className="slegend small" aria-label="Legend">
            {(["prep", "review", "owner", "other"] as Stage[]).map((st) => <span key={st}><i className={`sw ${st}`} />{STAGE_LABEL[st]}</span>)}
          </div>

          {view === "week" ? (
            <div className="sched-scroll">
              <div className="planner" style={{ gridTemplateColumns: `minmax(150px, 0.9fr) repeat(${weekDays.length}, minmax(150px, 1fr))` }}>
                <div className="pcell phead">Person</div>
                {weekDays.map((d) => <div key={d} className="pcell phead">{fmtDate(d, true)}</div>)}
                {employees.map((e) => {
                  const wUsed = weekIdx.reduce((s, i) => s + usedOf(e.id, i), 0);
                  const wCap = weekIdx.reduce((s, i) => s + capOf(e.id, i), 0);
                  return (
                    <Fragment key={e.id}>
                      <div className="pcell pperson">
                        <strong>{e.name}</strong>
                        <span className="small muted">{e.role}</span>
                        <span className="small tnum">{fmtWork(wUsed)} of {fmtWork(wCap)} this week</span>
                        <Bar used={wUsed} cap={wCap} />
                      </div>
                      {weekIdx.map((i) => {
                        const cap = capOf(e.id, i);
                        const used = usedOf(e.id, i);
                        const items = itemsOf(e.id, i);
                        if (cap <= 0 && items.length === 0) return <div key={i} className="pcell off"><span className="small muted">{offReason(e.id, days[i])}</span></div>;
                        return (
                          <div key={i} className="pcell">
                            {items.map((p) => <Block key={p.id} p={p} i={i} />)}
                            {items.length === 0 && <span className="small muted">Free</span>}
                            <div className="pfoot small tnum">
                              <span>{fmtWork(used)} / {fmtWork(cap)}</span>
                              <span className="muted">{cap - used > 0.01 ? `${fmtWork(cap - used)} left` : "Full"}</span>
                            </div>
                            <Bar used={used} cap={cap} />
                          </div>
                        );
                      })}
                    </Fragment>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="agenda">
              {days.map((d, i) => {
                const rows = employees.flatMap((e) => itemsOf(e.id, i).map((p) => ({ e, p })));
                if (hideEmpty && rows.length === 0) return null;
                const used = employees.reduce((s, e) => s + usedOf(e.id, i), 0);
                const cap = employees.reduce((s, e) => s + capOf(e.id, i), 0);
                return (
                  <section key={d} className="aday">
                    <h3 className="row" style={{ justifyContent: "space-between" }}>
                      <span>{fmtDate(d, true)}</span>
                      <span className="small muted tnum">{fmtWork(used)} of {fmtWork(cap)} scheduled</span>
                    </h3>
                    {rows.length === 0 && <p className="small muted">No work scheduled.</p>}
                    {rows.map(({ e, p }) => (
                      <div key={`${e.id}-${p.id}`} className="arow">
                        <span className="small muted aperson">{e.name}</span>
                        <Block p={p} i={i} />
                      </div>
                    ))}
                  </section>
                );
              })}
            </div>
          )}

          {selTask && (
            <div className="seqpanel">
              <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
                <h3>{clientName(selTask.id)}: steps in order</h3>
                <a href={`#/work/schedule/${selTask.id}`} className="small">Open step</a>
              </div>
              <ol className="seq">
                {chain.map((t) => {
                  const p = run.plans.find((x) => x.id === t.id);
                  const b = run.blocked.find((x) => x.id === t.id);
                  const daysOn = p ? p.hoursByDay.map((h, i) => (h > 0 ? i : -1)).filter((i) => i >= 0) : [];
                  return (
                    <li key={t.id} className={t.id === selTask.id ? "cur" : ""}>
                      <span><strong>{t.name}</strong>{t.dependsOn.length > 0 && <span className="small muted"> after {t.dependsOn.map((d) => taskOf(d)?.name).filter(Boolean).join(", ")}</span>}</span>
                      <span className="small muted">
                        {t.state === "done" ? "Done" : p ? `${empName(p.assignee)} · ${daysOn.length ? `${fmtDate(days[daysOn[0]])}${daysOn.length > 1 ? ` to ${fmtDate(days[daysOn[daysOn.length - 1]])}` : ""}` : "no hours needed"}${p.finishDay === null ? " · continues after this window" : ""}` : b ? b.reason : t.actor === "client" ? "Client step" : TASK_STATE_LABEL[t.state]}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </div>
      )}

      {run && !stale && role.kind === "manager" && (
        <div className="card">
          <div className="card-pad" style={{ paddingBottom: 8 }}>
            <h2>Assignment changes to approve</h2>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 36 }}><span className="sr-only">Approve</span></th>
                <th>Step</th>
                <th>Now</th>
                <th>Proposed</th>
                <th>Finishes</th>
              </tr>
            </thead>
            <tbody>
              {changes.length === 0 && (
                <tr>
                  <td colSpan={5} className="muted small">No changes to current owners. Approving records the day plan.</td>
                </tr>
              )}
              {changes.map((p) => {
                const t = taskOf(p.id)!;
                return (
                  <tr key={p.id}>
                    <td>
                      <input type="checkbox" aria-label={`Approve ${clientName(p.id)}: ${t.name}`} checked={!skip.has(p.id)} disabled={!valid || !!run.appliedAt} onChange={(ev) => { const n = new Set(skip); if (ev.target.checked) n.delete(p.id); else n.add(p.id); setSkip(n); }} />
                    </td>
                    <td>{clientName(p.id)}: {t.name}</td>
                    <td>{empName(t.assigneeId)}</td>
                    <td><strong>{empName(p.assignee)}</strong></td>
                    <td className="small">{p.finishDay !== null ? fmtDate(days[p.finishDay], true) : `Continues after ${fmtDate(days[days.length - 1])}`}{p.lateDays > 0 || p.pastDue ? <span className="delta-down"> · late</span> : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="drawer-foot" style={{ justifyContent: "flex-end", gap: 12 }}>
            {!valid && <span className="small muted">Only a valid proposal can be approved.</span>}
            {valid && skip.size > 0 && !run.appliedAt && <span className="small muted">Unticked changes keep their current owner. Propose again after approving to check the mix.</span>}
            <button className="btn primary" disabled={!valid || !!run.appliedAt} onClick={() => applySchedule(approveIds)}>
              <Icon name="check" size={16} /> {run.appliedAt ? "Approved" : "Approve schedule"}
            </button>
          </div>
        </div>
      )}

      {run && !stale && run.blocked.length > 0 && (
        <details className="card card-pad">
          <summary style={{ cursor: "pointer" }}>{plural(run.blocked.length, "step")} not in this proposal because {run.blocked.length === 1 ? "it is" : "they are"} not ready yet</summary>
          <ul className="small" style={{ marginTop: 8, paddingLeft: 18 }}>
            {run.blocked.map((b) => (
              <li key={b.id}>
                {clientName(b.id)}: {taskOf(b.id)?.name} <span className="muted">· {b.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function TaskDrawer({ ws, role, t, onClose }: { ws: Workspace; role: Role; t: Task; onClose: () => void }) {
  const { e, c } = clientOf(ws, t);
  const who = accountable(ws, t);
  const [actual, setActual] = useState(String(Math.round(((t.actualMinutes || t.estimateMinutes) / 60) * 100) / 100));
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState<"none" | "block" | "return">("none");
  const qualified = ws.employees.filter((x) => x.active && (!t.skill || x.skills.includes(t.skill)));
  const rs = reminderStatus(ws, t);
  const isStaff = role.kind !== "client";
  const mineOrMgr = role.kind === "manager" || (role.kind === "staff" && (t.assigneeId === role.employeeId || !t.assigneeId));
  const submittedFile = t.request?.submission?.fileName;

  return (
    <Drawer title={t.name} subtitle={`${c?.name} · ${e?.name}`} onClose={onClose}>
      <div className="stack-lg">
        <div className="row wrap" style={{ gap: 12 }}>
          <span className={`status ${stateClass(t.state, who.kind === "owner")}`}>{TASK_STATE_LABEL[t.state]}</span>
          {who.label && <span className="small">Next: <strong>{who.label}</strong></span>}
          {t.actor === "staff" && <span className="small muted">Estimate {hours(t.estimateMinutes / 60, 1)}</span>}
          {e?.dueDate && <span className="small muted">Engagement due {fmtDate(e.dueDate)}</span>}
        </div>

        {t.state === "in-review" && t.request && (
          <div className="card card-pad stack" style={{ background: "var(--surface-2)" }}>
            <h3>Client submission</h3>
            {submittedFile && (
              <div className="row small"><Icon name="file" size={16} /> {submittedFile}</div>
            )}
            {t.request.submission?.choice && <p className="small">Chose: <strong>{t.request.submission.choice}</strong></p>}
            {t.request.submission?.answer && <p className="small">“{t.request.submission.answer}”</p>}
            <p className="hint">Submitted {fmtDate(t.request.submission?.at.slice(0, 10) ?? null)}</p>
            {isStaff && mode !== "return" && (
              <div className="row">
                <button className="btn primary" onClick={() => act((w, r) => reviewAccept(w, r, t.id), { success: "Accepted. The next step is now ready.", undoLabel: "accept" })}>
                  <Icon name="check" size={16} /> Accept
                </button>
                <button className="btn" onClick={() => setMode("return")}>Return to client</button>
              </div>
            )}
            {mode === "return" && (
              <form className="stack" onSubmit={(ev) => { ev.preventDefault(); if (act((w, r) => reviewReturn(w, r, t.id, reason), { success: "Returned to the client with your note (simulated message)." })) setMode("none"); }}>
                <label className="label" htmlFor="ret">What is missing?</label>
                <input id="ret" className="input" autoFocus value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="e.g. Page 2 of the 1099-B is missing" />
                <div className="row">
                  <button className="btn primary" type="submit" disabled={!reason.trim()}>Send back</button>
                  <button className="btn ghost" type="button" onClick={() => setMode("none")}>Cancel</button>
                </div>
              </form>
            )}
          </div>
        )}

        {t.state === "waiting-client" && t.request && (
          <div className="stack">
            <p className="small">Waiting for {c?.name}: {t.request.instructions}</p>
            {t.request.returnReason && <Callout kind="warning">Returned with note: {t.request.returnReason}</Callout>}
            {isStaff && (
              <div className="row wrap">
                <button className="btn" onClick={() => act((w, r) => sendReminder(w, r, t.id, true), { success: "Reminder logged (simulated; nothing was sent)." })} disabled={rs.sent >= ws.reminders.maxReminders}>
                  <Icon name="bell" size={16} /> Send reminder
                </button>
                <span className="hint">{rs.sent} sent. {rs.reason}</span>
              </div>
            )}
          </div>
        )}

        {t.state === "blocked" && (
          <Callout kind="danger">
            Blocked: {t.blockedReason}
            {mineOrMgr && <div style={{ marginTop: 8 }}><button className="btn sm" onClick={() => act((w, r) => unblock(w, r, t.id), { success: "Blocker cleared." })}>Clear blocker</button></div>}
          </Callout>
        )}

        {t.actor === "staff" && (t.state === "ready" || t.state === "in-progress") && mineOrMgr && (
          <div className="stack">
            <div className="row wrap" style={{ alignItems: "flex-end" }}>
              {t.state === "ready" && (
                <button className="btn primary" onClick={() => act((w, r) => startTask(w, r, t.id), { success: "Started." })}>
                  <Icon name="play" size={16} /> Start
                </button>
              )}
              <div className="field" style={{ width: 130 }}>
                <label htmlFor="act">Time spent</label>
                <input id="act" className="input" inputMode="decimal" value={actual} onChange={(ev) => setActual(ev.target.value)} aria-describedby="act-h" />
              </div>
              <button
                className={t.state === "in-progress" ? "btn primary" : "btn"}
                onClick={() => {
                  const h = Number(actual);
                  act((w, r) => completeTask(w, r, t.id, Number.isFinite(h) ? Math.round(h * 60) : NaN), { success: "Done. Later steps update automatically.", undoLabel: "complete" });
                }}
              >
                <Icon name="check" size={16} /> Mark done
              </button>
              <button className="btn ghost" onClick={() => setMode(mode === "block" ? "none" : "block")}>
                <Icon name="flag" size={16} /> Flag a blocker
              </button>
            </div>
            <span id="act-h" className="hint">Estimate {hours(t.estimateMinutes / 60, 2)}</span>
            {mode === "block" && (
              <form className="row" onSubmit={(ev) => { ev.preventDefault(); if (act((w, r) => flagBlocked(w, r, t.id, reason), { success: "Flagged. Your manager will see it on Today." })) setMode("none"); }}>
                <input className="input" autoFocus aria-label="What is blocking this step" placeholder="What is blocking this?" value={reason} onChange={(ev) => setReason(ev.target.value)} />
                <button className="btn" type="submit" disabled={!reason.trim()}>Flag</button>
              </form>
            )}
          </div>
        )}

        {t.actor === "staff" && role.kind === "manager" && !["done", "canceled"].includes(t.state) && (
          <div className="field" style={{ maxWidth: 320 }}>
            <label htmlFor="assignee">Assigned to</label>
            <select id="assignee" className="input" value={t.assigneeId ?? ""} onChange={(ev) => act((w, r) => assignTask(w, r, t.id, ev.target.value || null), { success: "Assignment saved." })} disabled={t.state === "in-progress"}>
              <option value="">Unassigned</option>
              {qualified.map((x) => (
                <option key={x.id} value={x.id}>{x.name}</option>
              ))}
            </select>
          </div>
        )}

        {Object.keys(t.scheduled).length > 0 && (
          <p className="small">Planned: {Object.entries(t.scheduled).map(([d, h]) => `${fmtDate(d, true)} ${hours(h)}`).join(", ")}</p>
        )}
        <details>
          <summary className="small" style={{ cursor: "pointer" }}>History</summary>
          <ul className="timeline">
            {[...t.history].reverse().map((h, i) => (
              <li key={i}>
                <span className="dot"><Icon name="dot" size={12} /></span>
                <div>
                  <div className="small">{TASK_STATE_LABEL[h.state]}{h.note ? `: ${h.note}` : ""}</div>
                  <div className="hint">{h.at.slice(0, 10)} {h.at.slice(11, 16)} · {h.by}</div>
                </div>
              </li>
            ))}
          </ul>
        </details>
        <a className="small" href={`#/clients/${e?.id}`}>Open engagement</a>
      </div>
    </Drawer>
  );
}
