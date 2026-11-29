import { useMemo, useState } from "react";
import { useStore } from "../app/store";
import { daysBetween, addDays } from "../domain/dates";
import { money, hours, pct, Callout, Seg, CAN_DOWNLOAD } from "../ui/components";
import type { Workspace, Task } from "../domain/types";

const MIN_N = 3;

interface EngStats {
  id: string;
  template: string;
  client: string;
  completed: string;
  estimate: number;
  actual: number;
  leadDays: number;
  clientWaitDays: number;
  internalWaitDays: number;
  contribution: number;
}

function intervals(t: Task, from: Task["state"], to: Task["state"][]): number {
  let total = 0;
  let start: string | null = null;
  for (const h of t.history) {
    if (h.state === from && start === null) start = h.at;
    else if (start && to.includes(h.state)) {
      total += Math.max(0, (Date.parse(h.at) - Date.parse(start)) / 86400000);
      start = null;
    }
  }
  return total;
}

function stats(ws: Workspace, sinceDays: number): EngStats[] {
  const since = addDays(ws.today, -sinceDays);
  return ws.engagements
    .filter((e) => e.stage === "completed" && e.completedAt && e.completedAt.slice(0, 10) >= since && e.startDate)
    .map((e) => {
      const ts = ws.tasks.filter((t) => t.engagementId === e.id);
      const staff = ts.filter((t) => t.actor === "staff");
      return {
        id: e.id,
        template: ws.templates.find((t) => t.id === e.templateId)?.name ?? "Custom",
        client: ws.clients.find((c) => c.id === e.clientId)?.name ?? "",
        completed: e.completedAt!.slice(0, 10),
        estimate: staff.reduce((s, t) => s + t.estimateMinutes, 0) / 60,
        actual: staff.reduce((s, t) => s + t.actualMinutes, 0) / 60,
        leadDays: daysBetween(e.startDate!, e.completedAt!.slice(0, 10)),
        // client waiting = open request until the client submits; internal waiting = ready until work starts
        clientWaitDays: ts.filter((t) => t.actor === "client").reduce((s, t) => s + intervals(t, "waiting-client", ["in-review"]), 0),
        internalWaitDays: staff.reduce((s, t) => s + intervals(t, "ready", ["in-progress"]), 0) + ts.filter((t) => t.actor === "client").reduce((s, t) => s + intervals(t, "in-review", ["done", "waiting-client"]), 0),
        contribution: (e.fee ?? 0) - e.directCost,
      };
    });
}

export function PerformancePage() {
  const ws = useStore((s) => s.ws);
  const [range, setRange] = useState<"30" | "60" | "120">("120");
  const rows = useMemo(() => stats(ws, Number(range)), [ws, range]);
  const byTemplate = useMemo(() => {
    const m = new Map<string, EngStats[]>();
    for (const r of rows) m.set(r.template, [...(m.get(r.template) ?? []), r]);
    return [...m.entries()].map(([template, list]) => {
      const n = list.length;
      const est = list.reduce((s, r) => s + r.estimate, 0);
      const act = list.reduce((s, r) => s + r.actual, 0);
      const avg = (f: (r: EngStats) => number) => list.reduce((s, r) => s + f(r), 0) / n;
      return {
        template,
        n,
        ratio: est > 0 ? act / est : null,
        avgActual: avg((r) => r.actual),
        lead: avg((r) => r.leadDays),
        clientWait: avg((r) => r.clientWaitDays),
        internalWait: avg((r) => r.internalWaitDays),
        perHour: act > 0 ? list.reduce((s, r) => s + r.contribution, 0) / act : null,
      };
    });
  }, [rows]);
  const totalClientWait = rows.reduce((s, r) => s + r.clientWaitDays, 0);
  const totalInternalWait = rows.reduce((s, r) => s + r.internalWaitDays, 0);
  const totalLead = rows.reduce((s, r) => s + r.leadDays, 0);
  // Real proposal outcomes, counted from the audit log (never guessed).
  const signed = ws.audit.filter((a) => a.action === "Stage: active").length;
  const declined = ws.audit.filter((a) => a.action === "Stage: declined").length;
  const pipeline = ["prospect", "screening", "proposal", "active", "declined", "deferred", "referred"].map((s) => ({ s, n: ws.engagements.filter((e) => e.stage === s).length }));

  const exportCsv = () => {
    const head = "client,template,completed,estimate_h,actual_h,lead_days,client_wait_days,internal_wait_days,contribution";
    const lines = rows.map((r) => [r.client, r.template, r.completed, r.estimate.toFixed(2), r.actual.toFixed(2), r.leadDays, r.clientWaitDays.toFixed(1), r.internalWaitDays.toFixed(1), r.contribution].join(","));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([[head, ...lines].join("\n")], { type: "text/csv" }));
    a.download = "performance.csv";
    a.click();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Performance</h1>
        </div>
        <div className="spacer" />
        <Seg label="Completed in the last" value={range} onChange={setRange} options={[{ value: "30", label: "30 days" }, { value: "60", label: "60 days" }, { value: "120", label: "120 days" }]} />
        {CAN_DOWNLOAD && <button className="btn" onClick={exportCsv} disabled={!rows.length}>Export CSV</button>}
      </div>
      <Callout kind="warning">Fictional demo history.</Callout>
      <div style={{ height: 16 }} />
      {rows.length < MIN_N ? (
        <Callout>Only {rows.length} completed engagement{rows.length === 1 ? "" : "s"} in this period. At least {MIN_N} are needed.</Callout>
      ) : (
        <div className="stack-lg">
          <div className="card card-pad">
            <div className="summary-row">
              <div className="metric">
                <div className="v">{pct(totalClientWait / Math.max(totalLead, 1))}</div>
                <div className="l">of elapsed time was waiting on clients</div>
              </div>
              <div className="metric">
                <div className="v">{pct(totalInternalWait / Math.max(totalLead, 1))}</div>
                <div className="l">was waiting inside the firm (queues, reviews)</div>
              </div>
            </div>
          </div>
          <div className="card">
            <div className="card-pad" style={{ paddingBottom: 8 }}>
              <h2 style={{ fontSize: 15.5 }}>By service template</h2>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Template</th>
                    <th className="num">Completed</th>
                    <th className="num">Actual ÷ estimate</th>
                    <th className="num">Avg hours</th>
                    <th className="num">Avg days start to finish</th>
                    <th className="num">Client wait</th>
                    <th className="num">Internal wait</th>
                    <th className="num">Contribution per hour</th>
                  </tr>
                </thead>
                <tbody>
                  {byTemplate.map((t) => {
                    const ok = t.n >= MIN_N;
                    return (
                      <tr key={t.template}>
                        <td>{t.template}</td>
                        <td className="num">{t.n}</td>
                        <td className="num">{ok && t.ratio !== null ? <span className={t.ratio > 1.1 ? "delta-down" : undefined}>{t.ratio.toFixed(2)}×</span> : <span className="muted">Not enough data</span>}</td>
                        <td className="num">{ok ? hours(t.avgActual) : "–"}</td>
                        <td className="num">{ok ? `${t.lead.toFixed(0)} days` : "–"}</td>
                        <td className="num">{ok ? `${t.clientWait.toFixed(1)} days` : "–"}</td>
                        <td className="num">{ok ? `${t.internalWait.toFixed(1)} days` : "–"}</td>
                        <td className="num">{ok && t.perHour !== null ? money(t.perHour) : "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      <div style={{ height: 20 }} />
      <div className="card card-pad">
        <h2 style={{ fontSize: 15.5, marginBottom: 8 }}>Pipeline now</h2>
        <div className="row wrap" style={{ gap: 20 }}>
          {pipeline.map((p) => (
            <div key={p.s} className="metric">
              <div className="v" style={{ fontSize: 18 }}>{p.n}</div>
              <div className="l" style={{ textTransform: "capitalize" }}>{p.s}</div>
            </div>
          ))}
        </div>
        <div className="divider" />
        <div className="row wrap" style={{ gap: 20 }}>
          <div className="metric">
            <div className="v" style={{ fontSize: 18 }}>{signed}</div>
            <div className="l">Proposals signed</div>
          </div>
          <div className="metric">
            <div className="v" style={{ fontSize: 18 }}>{declined}</div>
            <div className="l">Proposals declined</div>
          </div>
          <div className="metric">
            <div className="v" style={{ fontSize: 18 }}>{signed + declined >= 5 ? pct(signed / (signed + declined)) : "–"}</div>
            <div className="l">{signed + declined >= 5 ? "Acceptance rate" : "Acceptance rate after 5 decisions"}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
