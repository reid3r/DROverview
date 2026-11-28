import { useMemo } from "react";
import { useStore } from "../app/store";
import { todayItems, bucketOf, BUCKET_LABEL, KIND_LABEL, type Bucket } from "../domain/today";
import { fmtDate, relDay } from "../domain/dates";
import { Icon, Empty, money } from "../ui/components";
import { accountable } from "../domain/workflow";

const BUCKETS: Bucket[] = ["overdue", "today", "week", "later", "none"];

export function TodayPage() {
  const ws = useStore((s) => s.ws);
  const role = useStore((s) => s.role);
  const scope = useStore((s) => s.scope);
  const all = useMemo(() => todayItems(ws, role, scope), [ws, role, scope]);
  const decisions = all.filter((i) => i.kind === "decide");
  const items = all.filter((i) => i.kind !== "decide");

  const active = new Set(ws.engagements.filter((e) => e.stage === "active").map((e) => e.id));
  const byWho = { client: 0, staff: 0, owner: 0, unassigned: 0 };
  for (const t of ws.tasks) {
    if (!active.has(t.engagementId) || !["waiting-client", "in-review", "ready", "in-progress", "blocked"].includes(t.state)) continue;
    const a = accountable(ws, t);
    if (a.kind in byWho) byWho[a.kind as keyof typeof byWho]++;
  }
  const pipeline = ws.engagements.filter((e) => e.stage === "prospect" || e.stage === "screening");

  return (
    <div className="page">
      <div className="page-head">
        <h1>{scope === "mine" ? "My day" : "Team today"}</h1>
        <span className="muted">{fmtDate(ws.today, true)}</span>
      </div>
      <div className="grid-main-side">
        <div className="card">
          {items.length === 0 && <Empty title="Nothing due" />}
          {BUCKETS.map((b) => {
            const list = items.filter((i) => bucketOf(ws.today, i.due) === b);
            if (!list.length) return null;
            return (
              <section key={b} aria-label={BUCKET_LABEL[b]}>
                <div className={`bucket-head ${b === "overdue" ? "danger" : ""}`}>
                  {BUCKET_LABEL[b]} <span>{list.length}</span>
                </div>
                {list.map((it) => (
                  <a key={it.id} className="today-row" href={`#/${it.link}`}>
                    <span className={`kind kind-${it.kind}`}>{KIND_LABEL[it.kind]}</span>
                    <span className="today-main">
                      <span className="today-title">{it.title}</span>
                      <span className="today-detail">{it.detail}</span>
                    </span>
                    <span className="today-due">{it.due ? relDay(ws.today, it.due) : ""}</span>
                    <Icon name="chevron" size={16} />
                  </a>
                ))}
              </section>
            );
          })}
        </div>
        <div className="stack-lg">
          {decisions.length > 0 && (
            <div className="card">
              <div className="side-head">Decisions</div>
              {decisions.map((d) => (
                <a key={d.id} className="today-row compact" href={`#/${d.link}`}>
                  <span className="today-main">
                    <span className="today-title">{d.title}</span>
                    <span className="today-detail">{d.detail}</span>
                  </span>
                  <Icon name="chevron" size={16} />
                </a>
              ))}
            </div>
          )}
          <div className="card">
            <div className="side-head">Open steps waiting on</div>
            <div className="kv-rows">
              {(
                [
                  ["client", "Clients", "s-client"],
                  ["staff", "Staff", "s-staff"],
                  ["owner", "Owner", "s-owner"],
                  ["unassigned", "Nobody", "s-risk"],
                ] as const
              ).map(([k, label, cls]) => (
                <a key={k} href="#/work" className="kv-row">
                  <span className={`status ${cls}`}>{label}</span>
                  <strong className="num">{byWho[k]}</strong>
                </a>
              ))}
            </div>
          </div>
          {role.kind === "manager" && (
            <a className="card kv-rows" href="#/plan" style={{ textDecoration: "none", color: "inherit" }}>
              <div className="side-head" style={{ padding: 0, border: 0 }}>Pipeline</div>
              <div className="kv-row"><span>Prospects</span><strong className="num">{pipeline.length}</strong></div>
              <div className="kv-row"><span>Quoted fees</span><strong className="num">{money(pipeline.reduce((s, e) => s + (e.fee ?? 0), 0))}</strong></div>
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
