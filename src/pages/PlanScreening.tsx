import { useState } from "react";
import { routingTree, rollback, validateTree, criteria, type TreeNode, type RoutingAssumptions } from "../models/decisionTree";
import { EditableNumber, money, pct, Callout } from "../ui/components";

const DEFAULTS: RoutingAssumptions = {
  consultCost: 300, // e.g. 1.5 owner hours at an assumed $200 opportunity value
  screenCost: 40,
  value: 4500,
  pFit: 0.6,
  pPass: 0.7,
  pFitGivenPass: 0.8,
};

function TreeView({ node, rolled, depth = 0, edge }: { node: TreeNode; rolled: Map<string, { value: number; bestChild?: number }>; depth?: number; edge?: { label: string; probability?: number; payoff?: number; best?: boolean } }) {
  const r = rolled.get(node.id)!;
  const kindLabel = node.kind === "decision" ? "Decision" : node.kind === "chance" ? "Chance" : "Outcome";
  return (
    <li style={{ listStyle: "none", marginLeft: depth ? 18 : 0, borderLeft: depth ? "1px solid var(--border)" : undefined, paddingLeft: depth ? 12 : 0 }}>
      <div className="row wrap" style={{ padding: "6px 0", gap: 8 }}>
        {edge && (
          <span style={{ fontWeight: edge.best ? 650 : 500 }}>
            {edge.label}
            {edge.probability !== undefined && <span className="muted"> ({pct(edge.probability)})</span>}
            {edge.payoff ? <span className="muted"> {money(edge.payoff, { sign: true })}</span> : null}
          </span>
        )}
        <span className="tag">{kindLabel}</span>
        <span className="muted small">{node.label}</span>
        <span className="spacer" />
        <span className="num small" style={{ fontWeight: 600 }}>
          {node.kind === "terminal" ? money(node.value) : `Expected ${money(r.value)}`}
        </span>
        {edge?.best && <span className="tag success">Best</span>}
      </div>
      {node.kind !== "terminal" && (
        <ul style={{ margin: 0, padding: 0 }}>
          {node.children.map((c, i) => (
            <TreeView
              key={c.node.id}
              node={c.node}
              rolled={rolled}
              depth={depth + 1}
              edge={{ label: c.label, probability: "probability" in c ? c.probability : undefined, payoff: c.payoff, best: node.kind === "decision" && r.bestChild === i }}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function ScreeningView() {
  const [a, setA] = useState<RoutingAssumptions>(DEFAULTS);
  const tree = routingTree(a);
  const errs = validateTree(tree);
  const pFitImplied = a.pPass * a.pFitGivenPass;
  const consistent = pFitImplied <= a.pFit + 1e-9;
  const rolled = errs.length ? null : rollback(tree);
  const root = rolled?.get("root");
  const names = ["Full consultation now", "Short screen first", "Refer out"];
  // Criteria without probabilities: states = prospect is a fit / is not a fit; screen assumed accurate for fits
  const payoff = [
    [a.value - a.consultCost, -a.consultCost],
    [a.value - a.consultCost - a.screenCost, -a.screenCost],
    [0, 0],
  ];
  const crit = criteria(payoff);
  const set = (k: keyof RoutingAssumptions) => (v: number | null) => v !== null && setA({ ...a, [k]: v });

  return (
    <div className="grid-main-side">
      <div className="card card-pad stack-lg">
        <div>
          <h2>How should a new inquiry be handled?</h2>
          <p className="small muted">A decision tree for one type of prospect. The firm already screens with a questionnaire; this compares routes for an inquiry like this one. Every number is your assumption.</p>
        </div>
        {errs.length > 0 && <Callout kind="danger">{errs.join(" ")}</Callout>}
        {rolled && root && (
          <>
            <Callout kind="accent">
              With these assumptions, <strong>{names[root.bestChild!].toLowerCase()}</strong> has the highest expected value ({money(root.value)} per inquiry).
            </Callout>
            <ul style={{ margin: 0, padding: 0 }}>
              <TreeView node={tree} rolled={rolled} />
            </ul>
          </>
        )}
        <div>
          <h3 style={{ marginBottom: 6 }}>If you do not trust the probabilities</h3>
          <p className="small muted" style={{ marginBottom: 8 }}>
            Compare routes on the two outcomes alone (fit or not a fit), assuming the screen correctly passes a good fit.
          </p>
          <table className="table">
            <thead>
              <tr>
                <th>Route</th>
                <th className="num">If a fit</th>
                <th className="num">If not a fit</th>
                <th className="num">Worst case</th>
                <th className="num">Largest regret</th>
              </tr>
            </thead>
            <tbody>
              {names.map((n, i) => (
                <tr key={n}>
                  <td>
                    {n}
                    {crit.maximin === i && <span className="tag" style={{ marginLeft: 6 }}>Best worst case</span>}
                    {crit.minimaxRegret === i && <span className="tag" style={{ marginLeft: 6 }}>Least regret</span>}
                  </td>
                  <td className="num">{money(payoff[i][0])}</td>
                  <td className="num">{money(payoff[i][1])}</td>
                  <td className="num">{money(crit.rows[i].maximin)}</td>
                  <td className="num">{money(crit.rows[i].maxRegret)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card card-pad stack">
        <h2>Assumptions</h2>
        <p className="hint">Fictional starting values. Replace them with your own estimates.</p>
        <dl className="kv" style={{ gridTemplateColumns: "1fr auto" }}>
          <dt>Cost of a full consultation</dt>
          <dd>
            <EditableNumber label="Consultation cost" value={a.consultCost} format={(v) => money(v)} onCommit={set("consultCost")} />
          </dd>
          <dt>Cost of a short screen</dt>
          <dd>
            <EditableNumber label="Screen cost" value={a.screenCost} format={(v) => money(v)} onCommit={set("screenCost")} />
          </dd>
          <dt>Contribution if the client signs</dt>
          <dd>
            <EditableNumber label="Contribution if signed" value={a.value} format={(v) => money(v)} onCommit={set("value")} />
          </dd>
          <dt>Chance an unscreened inquiry fits</dt>
          <dd>
            <EditableNumber label="Chance of fit" value={a.pFit} scale={100} max={100} format={(v) => pct(v)} onCommit={set("pFit")} />
          </dd>
          <dt>Chance an inquiry passes the screen</dt>
          <dd>
            <EditableNumber label="Chance of passing screen" value={a.pPass} scale={100} max={100} format={(v) => pct(v)} onCommit={set("pPass")} />
          </dd>
          <dt>Chance of fit after passing</dt>
          <dd>
            <EditableNumber label="Chance of fit after passing" value={a.pFitGivenPass} scale={100} max={100} format={(v) => pct(v)} onCommit={set("pFitGivenPass")} />
          </dd>
        </dl>
        {!consistent && (
          <Callout kind="warning">
            These chances imply {pct(pFitImplied)} of inquiries are fits that pass the screen, more than the {pct(a.pFit)} you said fit overall. Lower one of them.
          </Callout>
        )}
        {consistent && (
          <p className="hint">
            Implied: {pct(a.pFit - pFitImplied)} of inquiries are good fits the screen turns away (missed clients). The tree counts that loss.
          </p>
        )}
        <p className="hint">Routing is a suggestion for a person to review, never an automatic rejection.</p>
      </div>
    </div>
  );
}
