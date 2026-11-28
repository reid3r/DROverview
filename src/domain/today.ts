/**
 * The Today list: one deduplicated, prioritized list of things that need a decision or action,
 * each with a reason and the person who has to act. Derived from data; never stored.
 */
import type { Role, Workspace, Task } from "./types";
import { accountable, reminderStatus } from "./workflow";
import { workdaysBetween, daysBetween, fmtDate } from "./dates";
import { selectionHashSafe } from "./todayHelpers";

export type TodayGroup = "review" | "risk" | "decide" | "assign" | "client" | "mine";

export interface TodayItem {
  id: string;
  group: TodayGroup;
  priority: number; // lower is more urgent
  title: string;
  detail: string;
  who: "client" | "staff" | "owner" | "unassigned";
  whoLabel: string;
  link: string; // hash route
  taskId?: string;
  engagementId?: string;
}

export const GROUP_LABEL: Record<TodayGroup, string> = {
  review: "Client submissions to review",
  risk: "Deadlines at risk",
  decide: "Decisions waiting on you",
  assign: "Ready work with no owner",
  client: "Waiting on clients",
  mine: "Your next tasks",
};

function clientName(ws: Workspace, t: Task) {
  const e = ws.engagements.find((x) => x.id === t.engagementId);
  return ws.clients.find((c) => c.id === e?.clientId)?.name ?? "";
}

/**
 * scope "mine": only what this person must act on. scope "team": the whole team's open issues
 * (the owner's default). Decisions about prospects are shown to the owner in either scope.
 */
export function todayItems(ws: Workspace, role: Role, scope: "mine" | "team" = role.kind === "manager" ? "team" : "mine"): TodayItem[] {
  if (role.kind === "client") return [];
  const me = role.employeeId;
  const team = scope === "team";
  const items: TodayItem[] = [];
  const seen = new Set<string>();
  const add = (it: TodayItem) => {
    if (seen.has(it.id)) return;
    seen.add(it.id);
    items.push(it);
  };
  const activeIds = new Set(ws.engagements.filter((e) => e.stage === "active").map((e) => e.id));
  const sched = ws.lastSchedule;
  const lateFromSchedule = new Map<string, number>();
  if (sched) for (const p of sched.plans) if (p.lateDays > 0) lateFromSchedule.set(p.id, p.lateDays);

  for (const t of ws.tasks) {
    if (!activeIds.has(t.engagementId)) continue;
    const who = accountable(ws, t);
    const cn = clientName(ws, t);
    const mineOrManager = team || who.id === me;
    // Review of client submissions
    if (t.state === "in-review" && mineOrManager) {
      const waited = t.request?.submission ? Math.max(0, workdaysBetween(t.request.submission.at.slice(0, 10), ws.today)) : 0;
      add({ id: `rev:${t.id}`, group: "review", priority: 10 - Math.min(waited, 5), title: `Review ${cn}: ${t.name}`, detail: `Submitted ${waited === 0 ? "today" : `${waited} working day${waited > 1 ? "s" : ""} ago`}. Dependent work stays blocked until you accept it.`, who: who.kind === "owner" ? "owner" : "staff", whoLabel: who.label, link: `work/${t.id}`, taskId: t.id, engagementId: t.engagementId });
    }
    // Deadline risk: overdue or due within 2 working days and not started; or late in the schedule
    if (t.dueDate && !["done", "canceled"].includes(t.state) && (team || who.id === me)) {
      const d = workdaysBetween(ws.today, t.dueDate);
      const lateDays = lateFromSchedule.get(t.id);
      if (d < 0 || (d <= 1 && t.state !== "in-progress") || lateDays) {
        const what = d < 0 ? `${-d} working day${d === -1 ? "" : "s"} overdue` : d === 0 ? "due today" : d === 1 ? "due tomorrow" : `due in ${d} working days`;
        add({ id: `risk:${t.id}`, group: "risk", priority: d < 0 ? 0 : 5 + d, title: `${cn}: ${t.name}`, detail: `${what[0].toUpperCase()}${what.slice(1)}${lateDays ? `; the schedule finishes it ${lateDays} day${lateDays > 1 ? "s" : ""} late` : ""}. Next step: ${who.label || "not set"}.`, who: who.kind === "none" ? "unassigned" : (who.kind as TodayItem["who"]), whoLabel: who.label || "Nobody", link: `work/${t.id}`, taskId: t.id, engagementId: t.engagementId });
      }
    }
    // Ready but unassigned (manager)
    if (team && t.state === "ready" && t.actor === "staff" && !t.assigneeId) {
      add({ id: `assign:${t.id}`, group: "assign", priority: 30, title: `${cn}: ${t.name}`, detail: `Ready now, ${Math.round(t.estimateMinutes / 6) / 10} h estimated, nobody assigned.`, who: "unassigned", whoLabel: "Unassigned", link: `work/${t.id}`, taskId: t.id, engagementId: t.engagementId });
    }
    // Waiting on clients: only when a reminder is due or it has waited long
    if (t.state === "waiting-client" && (team || ws.engagements.find((e) => e.id === t.engagementId)?.leadId === me)) {
      const opened = [...t.history].reverse().find((h) => h.state === "waiting-client")?.at.slice(0, 10) ?? ws.today;
      const waited = workdaysBetween(opened, ws.today);
      const rs = reminderStatus(ws, t);
      if (rs.due || waited >= 5) {
        add({ id: `client:${t.id}`, group: "client", priority: 40 - Math.min(waited, 10), title: `${cn}: ${t.name}`, detail: `Waiting ${waited} working day${waited === 1 ? "" : "s"}. ${rs.due ? "A reminder is due." : rs.reason}`, who: "client", whoLabel: cn, link: `work/${t.id}`, taskId: t.id, engagementId: t.engagementId });
      }
    }
    // Staff: own ready / in-progress tasks
    if (!team && t.assigneeId === me && (t.state === "ready" || t.state === "in-progress")) {
      add({ id: `mine:${t.id}`, group: "mine", priority: 50 + (t.dueDate ? Math.max(0, daysBetween(ws.today, t.dueDate)) : 30), title: `${cn}: ${t.name}`, detail: `${t.state === "in-progress" ? "In progress" : "Ready to start"}${t.dueDate ? `, due ${fmtDate(t.dueDate, true)}` : ""}.`, who: "staff", whoLabel: who.label, link: `work/${t.id}`, taskId: t.id, engagementId: t.engagementId });
    }
  }

  if (role.kind === "manager") {
    const open = ws.engagements.filter((e) => e.stage === "prospect" || e.stage === "screening");
    const missingFee = open.filter((e) => e.fee === null);
    for (const e of missingFee) {
      const c = ws.clients.find((x) => x.id === e.clientId);
      add({ id: `fee:${e.id}`, group: "decide", priority: 22, title: `Add a fee estimate for ${c?.name}`, detail: "The plan cannot evaluate this prospect until it has a fee or fee range.", who: "owner", whoLabel: "You", link: `clients/${e.id}`, engagementId: e.id });
    }
    const evaluable = open.length - missingFee.length;
    const run = ws.liveRun;
    const stale = !run || run.inputHash !== selectionHashSafe(ws);
    if (evaluable > 0) {
      add({ id: "plan", group: "decide", priority: 20, title: stale ? `Decide on ${evaluable} prospects` : `Review the plan for ${evaluable} prospects`, detail: stale ? (run ? "Inputs changed since the last plan. Rerun it to get a current recommendation." : "Run the plan to see which engagements fit your team's qualified capacity.") : `The current plan selects ${run!.selectedIds.length}. Approve the ones you want to propose.`, who: "owner", whoLabel: "You", link: "plan" });
    }
    const proposals = ws.engagements.filter((e) => e.stage === "proposal");
    for (const e of proposals) {
      const c = ws.clients.find((x) => x.id === e.clientId);
      add({ id: `prop:${e.id}`, group: "decide", priority: 25, title: `Record ${c?.name}'s answer`, detail: "Proposal sent. Mark it signed to start work, or record that the client declined.", who: "owner", whoLabel: "You", link: `clients/${e.id}`, engagementId: e.id });
    }
  }
  return items.sort((a, b) => a.priority - b.priority);
}
