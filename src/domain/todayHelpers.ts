import type { Workspace } from "./types";
import { buildSelection, hashInput, planView } from "./planInputs";

/** Same hash as the plan screen uses, computed for live data. */
export function selectionHashSafe(ws: Workspace): string {
  const live = { ...ws, activeScenarioId: "live" };
  const view = planView(live);
  return hashInput({ i: buildSelection(view).input, base: view.plan.baseline });
}
