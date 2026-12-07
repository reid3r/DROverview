/**
 * Risk: two class models on the firm's own numbers.
 *   1. Hire now, wait, or contract help: a decision tree folded back with expected values,
 *      payoffs from the hiring simulation (same draws for every branch).
 *   2. How much time to hold back: the newsvendor buffer, critical ratio Cu / (Cu + Co).
 */
import { useEffect, useMemo, useState } from "react";
import { useStore } from "../app/store";
import { simulate, type SimResult } from "../models/simulation";
import { rollback, type TreeNode, type Rolled } from "../models/decisionTree";
import { solveReserve, validateDemand, expectedMismatch, type DemandPoint } from "../models/newsvendor";
import { buildSim, defaultHiringSettings, LATE_HIRE } from "../domain/hiringInputs";
import { hiringTree } from "../domain/hiringTree";
import { planMonths, planView, personMonthHours } from "../domain/planInputs";
import { ASSUMPTIONS as A, SOURCE_LABEL } from "../domain/assumptions";
import { EditableNumber, money, hours, pct, Callout } from "../ui/components";
import { downloadCsv } from "../app/exportCsv";

const IDS = { base: "none", hire: "ft", contract: "season", late: "late" };

export function RiskView() {
  return (
    <div className="stack-lg">
      <HireTree />
      <Buffer />
    </div>
  );
}

/* ---------------- 1. Decision tree ---------------- */

function HireTree() {
  const ws = useStore((s) => s.ws);
  const [result, setResult] = useState<SimResult | null>(null);
  useEffect(() => {
    // Let the page paint first, then run (about half a second).
    const t = setTimeout(() => {
      const st = defaultHiringSettings();
      st.hires = [...st.hires, { ...LATE_HIRE }];
      setResult(simulate(buildSim(ws, st)));
    }, 30);
    return () => clearTimeout(t);
  }, [ws]);
  const tree = useMemo(() => (result ? hiringTree(result, IDS) : null), [result]);
  const rolled = useMemo(() => (tree ? rollback(tree) : null), [tree]);
  const root = tree && rolled ? rolled.get("root")! : null;
  const options = tree && tree.kind === "decision" ? tree.children : [];
  const best = root?.bestChild ?? 0;

  const exportTree = () => {
    if (!tree || !rolled || tree.kind !== "decision") return;
    const rows: (string | number)[][] = [["Choice", "Demand", "Chance", "Then", "Payoff vs current team", "Expected value"]];
    for (const o of tree.children) {
      const c = o.node;
      if (c.kind !== "chance") continue;
      for (const k of c.children) {
        const leaf = k.node;
        if (leaf.kind === "terminal") rows.push([o.label, k.label, round(k.probability, 4), "", Math.round(leaf.value), Math.round(rolled.get(c.id)!.value)]);
        else if (leaf.kind === "decision") {
          const r = rolled.get(leaf.id)!;
          rows.push([o.label, k.label, round(k.probability, 4), leaf.children[r.bestChild ?? 0].label, Math.round(r.value), Math.round(rolled.get(c.id)!.value)]);
        }
      }
    }
    downloadCsv("hire-decision-tree.csv", rows);
  };

  return (
    <div className="card card-pad stack">
      <div className="row wrap" style={{ alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 260 }} className="stack">
          {root && options.length ? (
            <p className="answer">
              {options[best].label}: {money(root.value, { sign: true })} a year on average vs the current team.
            </p>
          ) : (
            <h2>Hire now, wait, or contract help?</h2>
          )}
          <p className="small muted">Folded back from the end: each circle is the average of its branches, each square takes the best one. Payoffs come from the hiring simulation.</p>
        </div>
        <button className="btn" disabled={!tree} onClick={exportTree}>
          Export for Excel
        </button>
      </div>
      {tree && rolled ? <TreeDiagram tree={tree} rolled={rolled} /> : <div className="tree-wait muted small">Playing out the year…</div>}
    </div>
  );
}

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

function TreeDiagram({ tree, rolled }: { tree: TreeNode; rolled: Map<string, Rolled> }) {
  if (tree.kind !== "decision") return null;
  const ROW = 30;
  const TOP = 26;
  const leaves = tree.children.map((o) => (o.node.kind === "chance" ? o.node.children.length : 1));
  const total = leaves.reduce((a, b) => a + b, 0);
  const H = TOP * 2 + (total - 1) * ROW + (tree.children.length - 1) * 14;
  const best = rolled.get("root")!.bestChild ?? 0;
  let row = 0;
  const groups = tree.children.map((o, i) => {
    const ys = Array.from({ length: leaves[i] }, (_, k) => TOP + (row + k) * ROW + i * 14);
    row += leaves[i];
    return { o, ys, y: (ys[0] + ys[ys.length - 1]) / 2, chosen: i === best };
  });
  const midY = (groups[0].y + groups[groups.length - 1].y) / 2;
  const X = { root: 18, split: 60, chance: 330, leafSplit: 380, leaf: 500 };
  return (
    <div className="tree-wrap">
      <svg className="tree" viewBox={`0 0 760 ${H}`} role="img" aria-label="Decision tree: hire now, contract seasonal help now, or wait and see">
        {groups.map(({ o, ys, y, chosen }, i) => {
          const c = o.node;
          const ev = rolled.get(c.id)!.value;
          const cls = chosen ? "t-line on" : "t-line";
          return (
            <g key={i}>
              <path className={cls} d={`M${X.root + 12} ${midY} H${X.split} V${y} H${X.chance - 8}`} />
              {!chosen && <path className="t-prune" d={`M${X.chance - 70} ${y - 6} l6 12 M${X.chance - 63} ${y - 6} l6 12`} />}
              <text className={chosen ? "t-label on" : "t-label"} x={X.split + 10} y={y - 8}>
                {o.label}
              </text>
              <text className="t-ev" x={X.split + 10} y={y + 15}>
                {money(ev, { sign: true })}
              </text>
              <circle className={chosen ? "t-node on" : "t-node"} cx={X.chance} cy={y} r={7} />
              {c.kind === "chance" &&
                c.children.map((k, j) => {
                  const ly = ys[j];
                  const leaf = k.node;
                  let text = "";
                  let sub = "";
                  if (leaf.kind === "terminal") text = money(leaf.value, { sign: true });
                  else if (leaf.kind === "decision") {
                    const r = rolled.get(leaf.id)!;
                    sub = leaf.children[r.bestChild ?? 0].label;
                    text = money(r.value, { sign: true });
                  }
                  return (
                    <g key={j}>
                      <path className={chosen ? "t-line on" : "t-line"} d={`M${X.chance + 7} ${y} H${X.leafSplit - 20} V${ly} H${X.leaf - 10}`} />
                      <text className="t-small" x={X.leafSplit - 12} y={ly - 6}>
                        {k.label.replace(" demand", "")} · {pct(k.probability)}
                      </text>
                      {leaf.kind === "decision" ? <rect className="t-node sq" x={X.leaf - 10} y={ly - 5} width={10} height={10} /> : <path className="t-leaf" d={`M${X.leaf - 10} ${ly} l8 -5 v10 z`} />}
                      <text className={leaf.kind === "terminal" ? "t-val" : "t-val"} x={X.leaf + 8} y={ly + 4}>
                        {text}
                        {sub && <tspan className="t-then"> {sub === "Stay as is" ? "stay as is" : "bring in help late"}</tspan>}
                      </text>
                    </g>
                  );
                })}
            </g>
          );
        })}
        <rect className="t-node sq on" x={X.root} y={midY - 6} width={12} height={12} />
      </svg>
    </div>
  );
}

/* ---------------- 2. Buffer (newsvendor) ---------------- */

function Buffer() {
  const ws = useStore((s) => s.ws);
  const view = planView(ws);
  const reserveShare = view.plan.reserveShare;
  const team = useMemo(() => {
    const months = planMonths(view, { ...view.plan, horizonMonths: 12 }).filter((m) => m.index > 0 && m.seasonFactor <= 1);
    const people = view.employees.filter((e) => e.active);
    const per = months.map((m) => people.reduce((s, e) => s + personMonthHours(e, m, reserveShare).productive, 0));
    return per.reduce((a, b) => a + b, 0) / Math.max(1, per.length);
  }, [view, reserveShare]);
  const perInquiry = A.firstMeetingHours.value + A.goodFitRate.value * A.signRate.value * A.strategyHours.value.mode;
  const [demand, setDemand] = useState<DemandPoint[]>(() =>
    A.inquiriesPerMonth.value.values.map((n, i) => ({ hours: Math.round(n * perInquiry), probability: A.inquiriesPerMonth.value.probabilities[i] })),
  );
  const [cu, setCu] = useState(() => Math.round(A.strategyFee.value.mode / A.strategyHours.value.mode - A.overheadPerHour.value));
  const [co, setCo] = useState(A.overheadPerHour.value);
  const errs = validateDemand(demand);
  const maxD = Math.max(1, ...demand.map((d) => d.hours));
  const range = Math.ceil(maxD * 1.25);
  const res = useMemo(() => (errs.length ? null : solveReserve(demand, cu, co, range)), [demand, cu, co, range, errs.length]);
  const current = Math.round(team * reserveShare);
  const cur = expectedMismatch(current, demand, cu, co);
  const maxCost = Math.max(1, ...(res?.table.map((r) => r.expectedCost) ?? [1]));
  const setD = (i: number, k: keyof DemandPoint) => (v: number | null) => v !== null && setDemand(demand.map((x, j) => (j === i ? { ...x, [k]: k === "hours" ? Math.round(v) : v } : x)));

  return (
    <div className="grid-main-side">
      <div className="card card-pad stack">
        {res ? (
          <p className="answer">
            Hold back about {hours(res.best, 0)} a month for new strategy work. The {pct(reserveShare)} buffer holds {hours(current, 0)}.
          </p>
        ) : (
          <h2>How much time to hold back?</h2>
        )}
        {errs.length > 0 && <Callout kind="danger">{errs.join(" ")}</Callout>}
        {res && (
          <>
            <div className="ratio">
              <div>
                <span className="label">Cover demand this often</span>
                <strong className="num">{pct(res.criticalRatio ?? 0)}</strong>
              </div>
              <div className="ratio-math small muted">
                {money(cu)} lost per hour short ÷ ({money(cu)} + {money(co)} per idle hour)
              </div>
            </div>
            <div>
              <div className="label" style={{ marginBottom: 18 }}>Expected cost of being wrong, by hours held back</div>
              <div className="nv-plot" role="img" aria-label={`Expected cost by hours held back; lowest at ${res.best} hours`}>
                {res.table.map((r) => (
                  <span key={r.q} className={r.q === res.best ? "nv-bar best" : "nv-bar"} style={{ height: `${Math.max(2, (r.expectedCost / maxCost) * 100)}%` }} title={`${r.q} h: ${money(r.expectedCost)}`} />
                ))}
                <span className="nv-mark best" style={{ left: `${((res.best + 0.5) / res.table.length) * 100}%` }}>
                  <span>Best</span>
                </span>
                {current <= range && (
                  <span className="nv-mark now" style={{ left: `${((current + 0.5) / res.table.length) * 100}%` }}>
                    <span>{pct(reserveShare)} now</span>
                  </span>
                )}
              </div>
              <div className="row small muted">
                <span>0 h</span>
                <span className="spacer" />
                <span>{range} h</span>
              </div>
            </div>
            <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Hold back</th>
                  <th className="num">Hours</th>
                  <th className="num">Short</th>
                  <th className="num">Idle</th>
                  <th className="num">Expected cost</th>
                </tr>
              </thead>
              <tbody>
                <tr aria-selected>
                  <td>Best</td>
                  <td className="num">{hours(res.best, 0)}</td>
                  <td className="num">{hours(res.table[res.best].expectedUnmet)}</td>
                  <td className="num">{hours(res.table[res.best].expectedUnused)}</td>
                  <td className="num">{money(res.bestCost)}</td>
                </tr>
                <tr>
                  <td>Average demand</td>
                  <td className="num">{hours(Math.round(res.meanDemand), 0)}</td>
                  <td className="num">{hours(expectedMismatch(Math.round(res.meanDemand), demand, cu, co).expectedUnmet)}</td>
                  <td className="num">{hours(expectedMismatch(Math.round(res.meanDemand), demand, cu, co).expectedUnused)}</td>
                  <td className="num">{money(expectedMismatch(Math.round(res.meanDemand), demand, cu, co).expectedCost)}</td>
                </tr>
                <tr>
                  <td>{pct(reserveShare)} buffer now</td>
                  <td className="num">{hours(current, 0)}</td>
                  <td className="num">{hours(cur.expectedUnmet)}</td>
                  <td className="num">{hours(cur.expectedUnused)}</td>
                  <td className="num">{money(cur.expectedCost)}</td>
                </tr>
              </tbody>
            </table>
            </div>
            <p className="small muted">The buffer also absorbs rework and interruptions, so it can stay above the best level for new work alone.</p>
          </>
        )}
      </div>
      <div className="card card-pad stack">
        <h2>Assumptions</h2>
        <table className="table">
          <thead>
            <tr>
              <th className="num">Hours a month</th>
              <th className="num">Chance</th>
            </tr>
          </thead>
          <tbody>
            {demand.map((d, i) => (
              <tr key={i}>
                <td className="num">
                  <EditableNumber label={`Demand level ${i + 1} hours`} value={d.hours} format={(v) => hours(v, 0)} onCommit={setD(i, "hours")} />
                </td>
                <td className="num">
                  <EditableNumber label={`Demand level ${i + 1} chance`} value={d.probability} scale={100} max={100} format={(v) => pct(v)} onCommit={setD(i, "probability")} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="kv" style={{ gridTemplateColumns: "1fr auto" }}>
          <dt>Lost per hour short</dt>
          <dd>
            <EditableNumber label="Lost per hour short" value={cu} format={(v) => money(v)} onCommit={(v) => v !== null && setCu(v)} />
          </dd>
          <dt>Lost per idle hour</dt>
          <dd>
            <EditableNumber label="Lost per idle hour" value={co} format={(v) => money(v)} onCommit={(v) => v !== null && setCo(v)} />
          </dd>
          <dt>Team hours a month</dt>
          <dd className="num">{hours(team, 0)}</dd>
        </dl>
        <p className="small muted">
          Demand: strategy inquiries a month × {hours(perInquiry)} each (first meeting plus the share that sign). Short: typical strategy fee per hour less overhead. Idle: overhead per hour ({SOURCE_LABEL[A.overheadPerHour.source]}).
        </p>
      </div>
    </div>
  );
}
