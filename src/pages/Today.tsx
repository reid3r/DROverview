import { useMemo } from "react";
import { useStore } from "../app/store";
import { todayItems, GROUP_LABEL, type TodayGroup } from "../domain/today";
import { fmtDate } from "../domain/dates";
import { Icon, Empty, plural, money } from "../ui/components";
import { accountable } from "../domain/workflow";

const ORDER: TodayGroup[] = ["review", "risk", "decide", "mine", "assign", "client"];
const WHO_LABEL = { client: "Client", staff: "Staff", owner: "Owner", unassigned: "Unassigned" } as const;

export function TodayPage() {
  const ws = useStore((s) => s.ws);
  const role = useStore((s) => s.role);
  const scope = useStore((s) => s.scope);
  const items = useMemo(() => todayItems(ws, role, scope), [ws, role, scope]);
  const me = role.kind !== "client" ? ws.employees.find((e) => e.id === role.employeeId) : null;

  // A few summaries that drive action: who is holding up active work right now.
  const active = new Set(ws.engagements.filter((e) => e.stage === "active").map((e) => e.id));
  const open = ws.tasks.filter((t) => active.has(t.engagementId) && ["waiting-client", "in-review", "ready", "in-progress", "blocked"].includes(t.state));
  const byWho = { client: 0, staff: 0, owner: 0, unassigned: 0 };
  for (const t of open) {
    const a = accountable(ws, t);
    if (a.kind === "client" || a.kind === "staff" || a.kind === "owner" || a.kind === "unassigned") byWho[a.kind]++;
  }
  const pipeline = ws.engagements.filter((e) => e.stage === "prospect" || e.stage === "screening");
  const pipelineFees = pipeline.reduce((s, e) => s + (e.fee ?? 0), 0);
  const unknownFees = pipeline.filter((e) => e.fee === null).length;
  const notifications = me ? ws.notifications.filter((n) => n.to.kind === "employee" && n.to.id === me.id).slice(0, 5) : [];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{scope === "mine" ? "My day" : "Team today"}</h1>
          <p>
            {fmtDate(ws.today, true)} · {items.length ? `${plural(items.length, "item")} need${items.length === 1 ? "s" : ""} attention${scope === "mine" ? " from you" : " across the team"}, most urgent first.` : scope === "mine" ? "Nothing needs you right now. Switch to Team to see everyone's work." : "Nothing needs attention right now."}
          </p>
        </div>
      </div>
      <div className="grid-main-side">
        <div className="card">
          {items.length === 0 && (
            <Empty title="You are clear">New client submissions, deadlines at risk and decisions will show up here.</Empty>
          )}
          {ORDER.map((g) => {
            const list = items.filter((i) => i.group === g);
            if (!list.length) return null;
            return (
              <section key={g} aria-label={GROUP_LABEL[g]}>
                <div className="group-row" style={{ padding: "8px 16px", background: "var(--surface-sunk)", fontSize: 12.5, fontWeight: 650, color: "var(--text-2)" }}>
                  {GROUP_LABEL[g]} · {list.length}
                </div>
                <div className="list">
                  {list.map((it) => (
                    <a key={it.id} className="list-item" href={`#/${it.link}`}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="title">{it.title}</div>
                        <div className="meta">{it.detail}</div>
                      </div>
                      <span className={`status ${it.who === "client" ? "s-client" : it.who === "owner" ? "s-owner" : it.who === "unassigned" ? "s-risk" : "s-staff"} hide-sm`} title="Who acts next">
                        {it.who === "owner" || it.who === "unassigned" ? WHO_LABEL[it.who] : it.whoLabel}
                      </span>
                      <Icon name="chevron" size={16} />
                    </a>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
        <div className="stack-lg">
          <div className="card card-pad">
            <h2 style={{ fontSize: 15.5, marginBottom: 4 }}>Who active work is waiting on</h2>
            <p className="hint" style={{ marginBottom: 12 }}>Open steps on {plural(active.size, "active engagement")}. Waiting time is not effort.</p>
            <div className="stack" style={{ gap: 8 }}>
              {(
                [
                  ["client", "Clients", "s-client", "work"],
                  ["staff", "Staff", "s-staff", "work"],
                  ["owner", "Owner", "s-owner", "work"],
                  ["unassigned", "Nobody assigned", "s-risk", "work"],
                ] as const
              ).map(([k, label, cls, link]) => (
                <a key={k} href={`#/${link}`} className="row" style={{ textDecoration: "none", color: "inherit" }}>
                  <span className={`status ${cls}`}>{label}</span>
                  <span className="spacer" />
                  <strong className="num">{byWho[k]}</strong>
                </a>
              ))}
            </div>
          </div>
          {scope === "mine" && me && <MyLoad />}
          {role.kind === "manager" && (
            <a className="card card-pad" href="#/plan" style={{ textDecoration: "none", color: "inherit", display: "block" }}>
              <h2 style={{ fontSize: 15.5, marginBottom: 4 }}>Pipeline</h2>
              <p className="small">
                {plural(pipeline.length, "prospect")} with {money(pipelineFees)} in quoted fees{unknownFees ? `, plus ${unknownFees} without a fee yet` : ""}. Not all of it fits.
              </p>
              <p className="small" style={{ marginTop: 8, color: "var(--accent)" }}>
                Decide on the Plan page <Icon name="arrow" size={14} />
              </p>
            </a>
          )}
          {notifications.length > 0 && (
            <div className="card card-pad">
              <h2 style={{ fontSize: 15.5, marginBottom: 8 }}>Recent notifications</h2>
              <ul className="timeline">
                {notifications.map((n) => (
                  <li key={n.id}>
                    <span className="dot"><Icon name="bell" size={12} /></span>
                    <div>
                      <div className="small">{n.text}</div>
                      <div className="hint">{n.at.slice(11, 16)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MyLoad() {
  const ws = useStore((s) => s.ws);
  const role = useStore((s) => s.role);
  if (role.kind === "client") return null;
  const mine = ws.tasks.filter((t) => t.assigneeId === role.employeeId && (t.state === "ready" || t.state === "in-progress"));
  const hoursOpen = mine.reduce((s, t) => s + Math.max(t.estimateMinutes - t.actualMinutes, 0), 0) / 60;
  const scheduled = Object.entries(
    mine.reduce<Record<string, number>>((acc, t) => {
      for (const [d, h] of Object.entries(t.scheduled)) acc[d] = (acc[d] ?? 0) + h;
      return acc;
    }, {}),
  ).sort();
  return (
    <a className="card card-pad" href="#/work" style={{ textDecoration: "none", color: "inherit", display: "block" }}>
      <h2 style={{ fontSize: 15.5, marginBottom: 4 }}>My open work</h2>
      <p className="small">
        {plural(mine.length, "step")} assigned to you, about {Math.round(hoursOpen * 10) / 10} h of estimated work.
      </p>
      {scheduled.length > 0 ? (
        <p className="small muted" style={{ marginTop: 6 }}>
          Approved schedule: {scheduled.slice(0, 5).map(([d, h]) => `${fmtDate(d, true)} ${Math.round(h * 10) / 10} h`).join(", ")}
        </p>
      ) : (
        <p className="hint" style={{ marginTop: 6 }}>No approved day plan yet.</p>
      )}
    </a>
  );
}
