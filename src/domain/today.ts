/**
 * The Today list. Each item has a type, the person who acts next and a due date.
 * Ordering rule (stated in the UI): grouped by when it is due (overdue, today, next 5 working
 * days, later), then by due date, then by type (reviews first, because they unblock other work).
 * Prospect decisions have no due date and are listed separately for the owner.
 */
import type { Role, Workspace, Task, ISODate } from "./types";
import { accountable, reminderStatus } from "./workflow";
import { workdaysBetween, addWorkdays } from "./dates";
import { selectionHashSafe } from "./todayHelpers";

export type TodayKind = "review" | "deadline" | "intake" | "unassigned" | "mine" | "client" | "decide";

export interface TodayItem {
  id: string;
  kind: TodayKind;
  title: string;
  detail: string;
  due: ISODate | null;
  who: "client" | "staff" | "owner" | "unassigned";
  whoLabel: string;
  link: string;
  taskId?: string;
  engagementId?: string;
}

export const KIND_LABEL: Record<TodayKind, string> = {
  review: "Review",
  intake: "Intake",
  deadline: "Deadline",
  unassigned: "Unassigned",
  mine: "Your task",
  client: "Waiting on client",
  decide: "Decision",
};
const KIND_ORDER: TodayKind[] = ["review", "deadline", "intake", "unassigned", "mine", "client", "decide"];

export type Bucket = "overdue" | "today" | "week" | "later" | "none";
export const BUCKET_LABEL: Record<Bucket, string> = { overdue: "Overdue", today: "Today", week: "Next 5 working days", later: "Later", none: "No date" };

export function bucketOf(today: ISODate, due: ISODate | null): Bucket {
  if (!due) return "none";
  const d = workdaysBetween(today, due);
  if (due < today) return "overdue";
  if (d === 0) return "today";
  if (d <= 5) return "week";
  return "later";
}

function clientName(ws: Workspace, t: Task) {
  const e = ws.engagements.find((x) => x.id === t.engagementId);
  return ws.clients.find((c) => c.id === e?.clientId)?.name ?? "";
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function todayItems(ws: Workspace, role: Role, scope: "mine" | "team" = role.kind === "manager" ? "team" : "mine"): TodayItem[] {
  if (role.kind === "client") return [];
  const me = role.employeeId;
  const team = scope === "team";
  const items: TodayItem[] = [];
  const seen = new Set<string>();
  const add = (it: TodayItem) => {
    const key = it.taskId ?? it.id; // one item per task
    if (seen.has(key)) return;
    seen.add(key);
    items.push(it);
  };
  const activeIds = new Set(ws.engagements.filter((e) => e.stage === "active").map((e) => e.id));
  const late = new Map<string, number>();
  if (ws.lastSchedule) for (const p of ws.lastSchedule.plans) if (p.lateDays > 0) late.set(p.id, p.lateDays);

  for (const t of ws.tasks) {
    if (!activeIds.has(t.engagementId)) continue;
    const who = accountable(ws, t);
    const cn = clientName(ws, t);
    const mine = who.id === me;
    const base = { taskId: t.id, engagementId: t.engagementId, link: `work/${t.id}` };
    const whoKind = (who.kind === "none" ? "unassigned" : who.kind) as TodayItem["who"];

    if (t.state === "in-review" && (team || mine)) {
      const sub = t.request?.submission?.at.slice(0, 10) ?? ws.today;
      const waited = Math.max(0, workdaysBetween(sub, ws.today));
      add({ ...base, id: `rev:${t.id}`, kind: "review", title: `${cn}: ${t.name}`, detail: waited === 0 ? "Submitted today" : `Submitted ${plural(waited, "day")} ago`, due: addWorkdays(sub, 1), who: whoKind, whoLabel: who.label });
    }
    const due = t.dueDate ?? ws.engagements.find((e) => e.id === t.engagementId)?.dueDate ?? null;
    if (due && !["done", "canceled", "not-ready", "waiting-client"].includes(t.state) && (team || mine)) {
      const d = workdaysBetween(ws.today, due);
      const ld = late.get(t.id);
      if (d < 0 || (d <= 1 && t.state !== "in-progress") || ld) {
        add({ ...base, id: `due:${t.id}`, kind: "deadline", title: `${cn}: ${t.name}`, detail: ld ? `Schedule finishes it ${plural(ld, "day")} late` : `Engagement due · ${who.label || "nobody assigned"}`, due, who: whoKind, whoLabel: who.label || "Unassigned" });
      }
    }
    if (team && t.state === "ready" && t.actor === "staff" && !t.assigneeId) {
      add({ ...base, id: `asg:${t.id}`, kind: "unassigned", title: `${cn}: ${t.name}`, detail: `${Math.round(t.estimateMinutes / 6) / 10} h`, due, who: "unassigned", whoLabel: "Unassigned" });
    }
    if (!team && t.assigneeId === me && (t.state === "ready" || t.state === "in-progress")) {
      add({ ...base, id: `mine:${t.id}`, kind: "mine", title: `${cn}: ${t.name}`, detail: t.state === "in-progress" ? "In progress" : "Ready", due, who: whoKind, whoLabel: who.label });
    }
    if (t.state === "waiting-client" && (team || ws.engagements.find((e) => e.id === t.engagementId)?.leadId === me)) {
      const opened = [...t.history].reverse().find((h) => h.state === "waiting-client")?.at.slice(0, 10) ?? ws.today;
      const waited = workdaysBetween(opened, ws.today);
      const rs = reminderStatus(ws, t);
      if (rs.due || waited >= 5) add({ ...base, id: `cl:${t.id}`, kind: "client", title: `${cn}: ${t.name}`, detail: `Waiting ${plural(waited, "day")}${rs.due ? " · reminder due" : ""}`, due, who: "client", whoLabel: cn });
    }
  }

  // Intake questionnaires waiting for a staff recommendation (target: 2 working days after inquiry)
  if (team || role.kind === "staff") {
    for (const e of ws.engagements) {
      if (!["prospect", "screening"].includes(e.stage) || !e.intake) continue;
      if (e.intakeReview && e.intakeReview.status !== "returned") continue;
      const c = ws.clients.find((x) => x.id === e.clientId);
      add({ id: `intake:${e.id}`, kind: "intake", title: `${c?.name}: ${e.name}`, detail: e.intakeReview?.status === "returned" ? `Sent back: ${e.intakeReview.ownerNote ?? ""}` : "Recommend take on, decline or more info", due: addWorkdays(c?.inquiryDate ?? ws.today, 2), who: "staff", whoLabel: "Staff", link: `intake/${e.id}`, engagementId: e.id });
    }
  }

  if (role.kind === "manager") {
    for (const e of ws.engagements.filter((x) => x.intakeReview?.status === "submitted")) {
      const c = ws.clients.find((x) => x.id === e.clientId);
      const by = ws.employees.find((x) => x.id === e.intakeReview!.byId)?.name.split(" ")[0] ?? "Staff";
      add({ id: `appr:${e.id}`, kind: "decide", title: `Approve intake: ${c?.name}`, detail: `${by} recommends: ${e.intakeReview!.recommendation === "take-on" ? "take on" : e.intakeReview!.recommendation === "decline" ? "decline" : "more information"}`, due: null, who: "owner", whoLabel: "You", link: `clients/${e.id}`, engagementId: e.id });
    }
    const open = ws.engagements.filter((e) => e.stage === "prospect" || e.stage === "screening");
    for (const e of open.filter((x) => x.fee === null)) {
      const c = ws.clients.find((x) => x.id === e.clientId);
      add({ id: `fee:${e.id}`, kind: "decide", title: `Add a fee for ${c?.name}`, detail: "Needed to evaluate", due: null, who: "owner", whoLabel: "You", link: `clients/${e.id}`, engagementId: e.id });
    }
    const evaluable = open.filter((x) => x.fee !== null).length;
    if (evaluable > 0) {
      const run = ws.liveRun;
      const stale = !run || run.inputHash !== selectionHashSafe(ws);
      add({ id: "plan", kind: "decide", title: `${plural(evaluable, "prospect")} to decide on`, detail: stale ? (run ? "Recommendation out of date" : "No recommendation yet") : `${run!.selectedIds.length} recommended`, due: null, who: "owner", whoLabel: "You", link: "plan" });
    }
    for (const e of ws.engagements.filter((x) => x.stage === "proposal")) {
      const c = ws.clients.find((x) => x.id === e.clientId);
      add({ id: `prop:${e.id}`, kind: "decide", title: `${c?.name}: proposal sent`, detail: "Record signed or declined", due: null, who: "owner", whoLabel: "You", link: `clients/${e.id}`, engagementId: e.id });
    }
  }
  return items.sort((a, b) => (a.due ?? "9999") < (b.due ?? "9999") ? -1 : (a.due ?? "9999") > (b.due ?? "9999") ? 1 : KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}
