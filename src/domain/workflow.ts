/**
 * Engagement and task workflow. Pure functions: each takes a workspace and returns a new one.
 *
 * Task state machine (one accountable actor per state):
 *   not-ready      -> (all predecessors done) ready | waiting-client      actor: whoever owns the predecessor
 *   waiting-client -> in-review (client submits)                          actor: client
 *   in-review      -> done (reviewer accepts) | waiting-client (returned) actor: engagement lead
 *   ready          -> in-progress -> done                                 actor: assignee (or unassigned)
 *   any open       -> blocked (flagged, with reason) -> back to derived state
 * Only a reviewer's acceptance completes a client task, and only done predecessors unlock work.
 */
import type {
  Engagement,
  EngagementTemplate,
  Task,
  TaskState,
  Workspace,
  ISODate,
  NotificationItem,
  Client,
  Role,
} from "./types";
import { addWorkdays, workdaysBetween, fmtDate } from "./dates";

let idCounter = 0;
export function newId(prefix: string): string {
  idCounter = (idCounter + 1) % 1e6;
  return `${prefix}-${Date.now().toString(36)}${idCounter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function stamp(ws: Workspace): string {
  const d = new Date();
  return `${ws.today}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

/** Scale non-fixed task minutes so the total matches an override; fixed tasks stay fixed. */
export function scaledMinutes(tpl: EngagementTemplate, overrideTotal: number | null): Map<string, number> {
  const out = new Map<string, number>();
  const staff = tpl.tasks.filter((t) => t.actor === "staff");
  const fixed = staff.filter((t) => t.fixed).reduce((s, t) => s + t.minutes, 0);
  const flex = staff.filter((t) => !t.fixed).reduce((s, t) => s + t.minutes, 0);
  const factor = overrideTotal === null || flex === 0 ? 1 : Math.max(0, overrideTotal - fixed) / flex;
  for (const t of tpl.tasks) out.set(t.key, t.actor === "client" ? 0 : t.fixed ? t.minutes : Math.round(t.minutes * factor));
  return out;
}

export function templateTotalMinutes(tpl: EngagementTemplate): number {
  return tpl.tasks.filter((t) => t.actor === "staff").reduce((s, t) => s + t.minutes, 0);
}

export function instantiateTasks(e: Engagement, tpl: EngagementTemplate, _start: ISODate): Task[] {
  const mins = scaledMinutes(tpl, e.effortOverrideMinutes);
  const idFor = (key: string) => `${e.id}--${key}`;
  return tpl.tasks.map((tt) => ({
    id: idFor(tt.key),
    engagementId: e.id,
    key: tt.key,
    name: tt.name,
    actor: tt.actor,
    skill: tt.skill,
    estimateMinutes: mins.get(tt.key) ?? tt.minutes,
    actualMinutes: 0,
    state: "not-ready" as TaskState,
    assigneeId: null,
    locked: false,
    // Steps have no dates of their own; the engagement has one target date (set when it starts).
    dueDate: null,
    dependsOn: tt.dependsOn.map(idFor),
    blockedReason: null,
    request: tt.request ? { kind: tt.request.kind, title: tt.name, instructions: tt.request.instructions, options: tt.request.options, submission: null, returnReason: null } : null,
    scheduled: {},
    history: [],
  }));
}

/** Re-derive states that depend on predecessors. Never changes in-progress, in-review, done, blocked or canceled. */
export function recomputeStates(ws: Workspace): Workspace {
  const byId = new Map(ws.tasks.map((t) => [t.id, t]));
  const engStage = new Map(ws.engagements.map((e) => [e.id, e.stage]));
  let changed = false;
  const tasks = ws.tasks.map((t) => {
    if (["in-progress", "in-review", "done", "blocked", "canceled"].includes(t.state)) return t;
    if (engStage.get(t.engagementId) !== "active") {
      if (t.state !== "not-ready") {
        changed = true;
        return { ...t, state: "not-ready" as TaskState };
      }
      return t;
    }
    const depsDone = t.dependsOn.every((d) => byId.get(d)?.state === "done" || byId.get(d)?.state === "canceled");
    const next: TaskState = !depsDone ? "not-ready" : t.actor === "client" ? "waiting-client" : "ready";
    if (next !== t.state) {
      changed = true;
      return { ...t, state: next, history: [...t.history, { at: `${ws.today}T09:00:00`, state: next, by: "System" }] };
    }
    return t;
  });
  return changed ? { ...ws, tasks } : ws;
}

export interface ActorInfo {
  kind: "client" | "staff" | "owner" | "unassigned" | "none";
  id: string | null;
  label: string;
}

/** Who is accountable for the next step on this task. */
export function accountable(ws: Workspace, t: Task): ActorInfo {
  const eng = ws.engagements.find((e) => e.id === t.engagementId);
  const client = ws.clients.find((c) => c.id === eng?.clientId);
  const lead = ws.employees.find((e) => e.id === eng?.leadId);
  switch (t.state) {
    case "waiting-client":
      return { kind: "client", id: client?.id ?? null, label: client?.name ?? "Client" };
    case "in-review":
      return lead
        ? { kind: lead.isOwner ? "owner" : "staff", id: lead.id, label: lead.name }
        : { kind: "unassigned", id: null, label: "No reviewer" };
    case "ready":
    case "in-progress":
    case "blocked": {
      const a = ws.employees.find((e) => e.id === t.assigneeId);
      if (!a) return { kind: "unassigned", id: null, label: "Unassigned" };
      return { kind: a.isOwner ? "owner" : "staff", id: a.id, label: a.name };
    }
    default:
      return { kind: "none", id: null, label: "" };
  }
}

function patchTask(ws: Workspace, id: string, f: (t: Task) => Task): Workspace {
  return { ...ws, tasks: ws.tasks.map((t) => (t.id === id ? f(t) : t)) };
}

export function audit(ws: Workspace, actor: string, action: string, detail: string): Workspace {
  return { ...ws, audit: [{ id: newId("a"), at: stamp(ws), actor, action, detail }, ...ws.audit].slice(0, 500) };
}

export function notify(ws: Workspace, n: Omit<NotificationItem, "id" | "at" | "read">): Workspace {
  if (ws.notifications.some((x) => x.key === n.key)) return ws; // idempotent
  return { ...ws, notifications: [{ ...n, id: newId("n"), at: stamp(ws), read: false }, ...ws.notifications].slice(0, 300) };
}

export function roleLabel(ws: Workspace, role: Role): string {
  if (role.kind === "client") return ws.clients.find((c) => c.id === role.clientId)?.name ?? "Client";
  return ws.employees.find((e) => e.id === role.employeeId)?.name ?? "Staff";
}

export class WorkflowError extends Error {}

function canActOnStaffTask(_ws: Workspace, role: Role, t: Task) {
  if (role.kind === "client") throw new WorkflowError("Clients cannot change internal tasks.");
  if (role.kind === "staff" && t.assigneeId && t.assigneeId !== role.employeeId)
    throw new WorkflowError("This task is assigned to someone else.");
}

export function startTask(ws: Workspace, role: Role, taskId: string): Workspace {
  const t = ws.tasks.find((x) => x.id === taskId);
  if (!t) throw new WorkflowError("Task not found.");
  canActOnStaffTask(ws, role, t);
  if (t.state !== "ready") throw new WorkflowError("Only ready tasks can be started.");
  const who = roleLabel(ws, role);
  let next = patchTask(ws, taskId, (x) => ({
    ...x,
    state: "in-progress",
    assigneeId: x.assigneeId ?? (role.kind !== "client" ? role.employeeId : null),
    history: [...x.history, { at: stamp(ws), state: "in-progress", by: who }],
  }));
  next = audit(next, who, "Started task", t.name);
  return next;
}

export function completeTask(ws: Workspace, role: Role, taskId: string, actualMinutes?: number): Workspace {
  const t = ws.tasks.find((x) => x.id === taskId);
  if (!t) throw new WorkflowError("Task not found.");
  canActOnStaffTask(ws, role, t);
  if (t.actor !== "staff") throw new WorkflowError("Client requests are completed by review.");
  if (t.state !== "in-progress" && t.state !== "ready") throw new WorkflowError("Only open tasks can be completed.");
  if (actualMinutes !== undefined && (!Number.isFinite(actualMinutes) || actualMinutes < 0)) throw new WorkflowError("Time spent must be zero or more.");
  const who = roleLabel(ws, role);
  let next = patchTask(ws, taskId, (x) => ({
    ...x,
    state: "done",
    actualMinutes: actualMinutes ?? (x.actualMinutes || x.estimateMinutes),
    assigneeId: x.assigneeId ?? (role.kind !== "client" ? role.employeeId : null),
    history: [...x.history, { at: stamp(ws), state: "done", by: who }],
  }));
  next = audit(next, who, "Completed task", t.name);
  next = recomputeStates(next);
  next = announceNewClientRequests(ws, next);
  next = maybeCompleteEngagement(next, t.engagementId);
  return next;
}

export function flagBlocked(ws: Workspace, role: Role, taskId: string, reason: string): Workspace {
  const t = ws.tasks.find((x) => x.id === taskId);
  if (!t) throw new WorkflowError("Task not found.");
  canActOnStaffTask(ws, role, t);
  if (!reason.trim()) throw new WorkflowError("Say what is blocking this task.");
  const who = roleLabel(ws, role);
  let next = patchTask(ws, taskId, (x) => ({ ...x, state: "blocked", blockedReason: reason.trim(), history: [...x.history, { at: stamp(ws), state: "blocked", by: who, note: reason.trim() }] }));
  next = audit(next, who, "Flagged a blocker", `${t.name}: ${reason.trim()}`);
  return next;
}

export function unblock(ws: Workspace, role: Role, taskId: string): Workspace {
  const t = ws.tasks.find((x) => x.id === taskId);
  if (!t || t.state !== "blocked") throw new WorkflowError("Task is not blocked.");
  canActOnStaffTask(ws, role, t);
  const who = roleLabel(ws, role);
  let next = patchTask(ws, taskId, (x) => ({ ...x, state: "not-ready", blockedReason: null, history: [...x.history, { at: stamp(ws), state: "not-ready", by: who, note: "Blocker cleared" }] }));
  next = audit(next, who, "Cleared a blocker", t.name);
  return recomputeStates(next);
}

export function assignTask(ws: Workspace, role: Role, taskId: string, employeeId: string | null): Workspace {
  if (role.kind !== "manager") throw new WorkflowError("Only a manager can assign work.");
  const t = ws.tasks.find((x) => x.id === taskId);
  if (!t) throw new WorkflowError("Task not found.");
  if (t.actor !== "staff") throw new WorkflowError("Client requests are not assigned to staff.");
  if (employeeId) {
    const e = ws.employees.find((x) => x.id === employeeId);
    if (!e) throw new WorkflowError("Person not found.");
    if (t.skill && !e.skills.includes(t.skill)) throw new WorkflowError(`${e.name} is not set up for ${t.skill} work.`);
  }
  let next = patchTask(ws, taskId, (x) => ({ ...x, assigneeId: employeeId, scheduled: {} }));
  const name = ws.employees.find((x) => x.id === employeeId)?.name ?? "nobody";
  next = audit(next, roleLabel(ws, role), "Assigned task", `${t.name} to ${name}`);
  if (employeeId) next = notify(next, { to: { kind: "employee", id: employeeId }, channel: "in-app", text: `You were assigned: ${t.name}`, key: `assign:${taskId}:${employeeId}:${next.audit[0].id}` });
  return next;
}

export function clientSubmit(
  ws: Workspace,
  role: Role,
  taskId: string,
  sub: { fileName?: string; answer?: string; choice?: string },
): Workspace {
  const t = ws.tasks.find((x) => x.id === taskId);
  if (!t || !t.request) throw new WorkflowError("Request not found.");
  const eng = ws.engagements.find((e) => e.id === t.engagementId)!;
  if (role.kind !== "client" || role.clientId !== eng.clientId) throw new WorkflowError("Only this client can respond to this request.");
  if (t.state !== "waiting-client") throw new WorkflowError("This request is not waiting for you.");
  if (t.request.kind === "decision" && !sub.choice) throw new WorkflowError("Choose one of the options.");
  if (t.request.kind === "document" && !sub.fileName) throw new WorkflowError("Attach a file first.");
  if ((t.request.kind === "link" || t.request.kind === "question") && !sub.answer?.trim() && !sub.fileName) throw new WorkflowError("Add a link or a short answer first.");
  const who = roleLabel(ws, role);
  let next = patchTask(ws, taskId, (x) => ({
    ...x,
    state: "in-review",
    request: { ...x.request!, submission: { at: stamp(ws), ...sub }, returnReason: null },
    history: [...x.history, { at: stamp(ws), state: "in-review", by: who }],
  }));
  next = audit(next, who, "Client submitted", t.name);
  if (eng.leadId)
    next = notify(next, { to: { kind: "employee", id: eng.leadId }, channel: "in-app", text: `${who} submitted "${t.name}". Ready for your review.`, key: `submit:${taskId}:${next.audit[0].id}` });
  return next;
}

export function reviewAccept(ws: Workspace, role: Role, taskId: string): Workspace {
  if (role.kind === "client") throw new WorkflowError("Clients cannot review their own submissions.");
  const t = ws.tasks.find((x) => x.id === taskId);
  if (!t || t.state !== "in-review") throw new WorkflowError("Nothing to review on this task.");
  const eng = ws.engagements.find((e) => e.id === t.engagementId)!;
  if (role.kind === "staff" && eng.leadId !== role.employeeId) throw new WorkflowError("Only the engagement lead or the owner can review this submission.");
  const who = roleLabel(ws, role);
  let next = patchTask(ws, taskId, (x) => ({ ...x, state: "done", history: [...x.history, { at: stamp(ws), state: "done", by: who }] }));
  next = audit(next, who, "Accepted client submission", t.name);
  next = notify(next, { to: { kind: "client", id: eng.clientId }, channel: "in-app", text: `We received "${t.name}" and it is complete. Thank you.`, key: `accept:${taskId}` });
  next = recomputeStates(next);
  next = announceNewClientRequests(ws, next);
  next = maybeCompleteEngagement(next, t.engagementId);
  return next;
}

export function reviewReturn(ws: Workspace, role: Role, taskId: string, reason: string): Workspace {
  if (role.kind === "client") throw new WorkflowError("Clients cannot review their own submissions.");
  const t = ws.tasks.find((x) => x.id === taskId);
  if (!t || t.state !== "in-review") throw new WorkflowError("Nothing to review on this task.");
  if (!reason.trim()) throw new WorkflowError("Tell the client what is missing.");
  const eng = ws.engagements.find((e) => e.id === t.engagementId)!;
  if (role.kind === "staff" && eng.leadId !== role.employeeId) throw new WorkflowError("Only the engagement lead or the owner can review this submission.");
  const who = roleLabel(ws, role);
  let next = patchTask(ws, taskId, (x) => ({
    ...x,
    state: "waiting-client",
    request: { ...x.request!, returnReason: reason.trim() },
    history: [...x.history, { at: stamp(ws), state: "waiting-client", by: who, note: reason.trim() }],
  }));
  next = audit(next, who, "Returned to client", `${t.name}: ${reason.trim()}`);
  next = notify(next, { to: { kind: "client", id: eng.clientId }, channel: "email-simulated", text: `We need one more thing for "${t.name}": ${reason.trim()}`, key: `return:${taskId}:${next.audit[0].id}` });
  return next;
}

/** Notify clients about requests that just opened. */
function announceNewClientRequests(before: Workspace, after: Workspace): Workspace {
  let next = after;
  const prev = new Map(before.tasks.map((t) => [t.id, t.state]));
  for (const t of after.tasks) {
    if (t.actor === "client" && t.state === "waiting-client" && prev.get(t.id) !== "waiting-client") {
      const eng = after.engagements.find((e) => e.id === t.engagementId)!;
      next = notify(next, { to: { kind: "client", id: eng.clientId }, channel: "email-simulated", text: `New request: ${t.name}${t.dueDate ? `, due ${fmtDate(t.dueDate)}` : ""}.`, key: `open:${t.id}:${t.history.length}` });
    }
  }
  return next;
}

function maybeCompleteEngagement(ws: Workspace, engagementId: string): Workspace {
  const ts = ws.tasks.filter((t) => t.engagementId === engagementId);
  if (ts.length && ts.every((t) => t.state === "done" || t.state === "canceled")) {
    const e = ws.engagements.find((x) => x.id === engagementId)!;
    if (e.stage === "active") {
      let next: Workspace = { ...ws, engagements: ws.engagements.map((x) => (x.id === engagementId ? { ...x, stage: "completed", completedAt: stamp(ws) } : x)) };
      next = audit(next, "System", "Engagement completed", e.name);
      return next;
    }
  }
  return ws;
}

/** Simulated reminder with cooldown, cap and idempotency. Returns null when a reminder is not due. */
export function reminderStatus(ws: Workspace, t: Task): { due: boolean; sent: number; reason: string } {
  if (t.state !== "waiting-client") return { due: false, sent: 0, reason: "Not waiting on the client." };
  const sent = ws.notifications.filter((n) => n.key.startsWith(`remind:${t.id}:`)).length;
  const openedAt = [...t.history].reverse().find((h) => h.state === "waiting-client")?.at.slice(0, 10) ?? ws.today;
  const lastSent = ws.notifications.find((n) => n.key.startsWith(`remind:${t.id}:`))?.at.slice(0, 10) ?? null;
  const r = ws.reminders;
  if (sent >= r.maxReminders) return { due: false, sent, reason: `Reached the limit of ${r.maxReminders} reminders. Consider a call.` };
  const since = workdaysBetween(lastSent ?? openedAt, ws.today);
  const need = lastSent ? r.everyDays : r.firstAfterDays;
  if (since < need) return { due: false, sent, reason: `Next reminder in ${need - since} working day${need - since === 1 ? "" : "s"}.` };
  return { due: true, sent, reason: "A reminder is due." };
}

export function sendReminder(ws: Workspace, role: Role, taskId: string, force = false): Workspace {
  if (role.kind === "client") throw new WorkflowError("Not allowed.");
  const t = ws.tasks.find((x) => x.id === taskId);
  if (!t) throw new WorkflowError("Task not found.");
  const st = reminderStatus(ws, t);
  if (!st.due && !(force && t.state === "waiting-client" && st.sent < ws.reminders.maxReminders)) throw new WorkflowError(st.reason);
  const eng = ws.engagements.find((e) => e.id === t.engagementId)!;
  let next = notify(ws, { to: { kind: "client", id: eng.clientId }, channel: "email-simulated", text: `Reminder: "${t.name}" is still open${t.dueDate ? ` and due ${fmtDate(t.dueDate)}` : ""}.`, key: `remind:${t.id}:${st.sent + 1}` });
  next = audit(next, roleLabel(ws, role), "Sent reminder (simulated)", t.name);
  return next;
}

/* ----- Engagement lifecycle ----- */

export function setStage(ws: Workspace, role: Role, engagementId: string, stage: Engagement["stage"], note = ""): Workspace {
  if (role.kind !== "manager") throw new WorkflowError("Only a manager can change an engagement's stage.");
  const e = ws.engagements.find((x) => x.id === engagementId);
  if (!e) throw new WorkflowError("Engagement not found.");
  const allowed: Record<string, Engagement["stage"][]> = {
    prospect: ["screening", "proposal", "deferred", "referred", "canceled"],
    screening: ["prospect", "proposal", "deferred", "referred", "canceled"],
    proposal: ["active", "declined", "deferred", "screening"],
    active: ["completed", "canceled"],
    deferred: ["screening", "proposal", "canceled"],
    referred: ["screening"],
    declined: ["screening"],
    completed: [],
    canceled: ["screening"],
  };
  if (!allowed[e.stage].includes(stage)) throw new WorkflowError(`Cannot move from ${e.stage} to ${stage}.`);
  const who = roleLabel(ws, role);
  let next: Workspace = { ...ws, engagements: ws.engagements.map((x) => (x.id === engagementId ? { ...x, stage } : x)) };
  if (stage === "active") {
    // Signed: set start date, re-date tasks from template offsets, open the first requests.
    const tpl = ws.templates.find((tp) => tp.id === e.templateId);
    next = {
      ...next,
      engagements: next.engagements.map((x) =>
        x.id === engagementId
          ? { ...x, startDate: ws.today, dueDate: x.dueDate ?? addWorkdays(ws.today, Math.max(10, ...(tpl?.tasks.map((k) => k.dueOffsetDays ?? 0) ?? [10]))), leadId: x.leadId ?? defaultLead(ws, e) }
          : x,
      ),
      clients: next.clients.map((c: Client) => (c.id === e.clientId ? { ...c, status: "active" } : c)),
    };
    next = recomputeStates(next);
    next = announceNewClientRequests(ws, next);
    next = notify(next, { to: { kind: "client", id: e.clientId }, channel: "email-simulated", text: `Welcome. Your ${e.name} engagement has started. Your portal shows what we need from you.`, key: `welcome:${e.id}` });
  }
  if (stage === "canceled") {
    next = { ...next, tasks: next.tasks.map((t) => (t.engagementId === engagementId && t.state !== "done" ? { ...t, state: "canceled" as TaskState } : t)) };
  }
  next = audit(next, who, `Stage: ${stage}`, `${e.name}${note ? `. ${note}` : ""}`);
  return next;
}

function defaultLead(ws: Workspace, e: Engagement): string | null {
  if (e.serviceType === "advisory") return ws.employees.find((x) => x.isOwner)?.id ?? null;
  return ws.employees.find((x) => x.skills.includes("review") && !x.isOwner)?.id ?? ws.employees[0]?.id ?? null;
}

export interface QuickAdd {
  clientName: string;
  kind: "individual" | "business";
  templateId: string;
  fee: number | null;
  effortHours: number | null;
  dueDate: ISODate | null;
  probability: number | null;
  referral: string | null;
  existingClientId?: string;
}

export function addProspect(ws: Workspace, role: Role, q: QuickAdd): { ws: Workspace; engagementId: string } {
  if (role.kind !== "manager") throw new WorkflowError("Only a manager can add prospects.");
  const name = q.clientName.trim().replace(/\s+/g, " ");
  if (!name && !q.existingClientId) throw new WorkflowError("Add a name or pseudonym.");
  if (name.length > 60) throw new WorkflowError("Names can be up to 60 characters.");
  const tpl = ws.templates.find((t) => t.id === q.templateId);
  if (!tpl) throw new WorkflowError("Choose a service template.");
  if (q.fee !== null && (!Number.isFinite(q.fee) || q.fee < 0)) throw new WorkflowError("Fee must be zero or more.");
  if (q.effortHours !== null && (!Number.isFinite(q.effortHours) || q.effortHours <= 0)) throw new WorkflowError("Effort must be above zero hours.");
  if (q.probability !== null && (q.probability < 0 || q.probability > 1)) throw new WorkflowError("Chance of signing must be between 0% and 100%.");
  let clientId = q.existingClientId;
  let next = ws;
  if (!clientId) {
    clientId = newId("cl");
    next = { ...next, clients: [...next.clients, { id: clientId, name, kind: q.kind, status: "prospect", inquiryDate: ws.today, referral: q.referral, notes: "" }] };
  }
  const e: Engagement = {
    id: newId("eng"),
    clientId,
    name: tpl.name,
    templateId: tpl.id,
    templateVersion: tpl.version,
    serviceType: tpl.serviceType,
    stage: "prospect",
    fee: q.fee,
    feeSource: q.fee === null ? "synthetic" : "owner",
    directCost: tpl.defaultDirectCost,
    probability: q.probability,
    effortOverrideMinutes: q.effortHours !== null ? Math.round(q.effortHours * 60) : null,
    dueDate: q.dueDate,
    eligibility: "eligible",
    eligibilityNote: "",
    decision: "auto",
    offerGroup: null,
    leadId: null,
    startDate: null,
    createdAt: stamp(ws),
    completedAt: null,
    intake: null,
    intakeReview: null,
  };
  next = { ...next, engagements: [...next.engagements, e], tasks: [...next.tasks, ...instantiateTasks(e, tpl, ws.today)] };
  next = audit(next, roleLabel(ws, role), "Added prospect", `${name || "Existing client"}: ${tpl.name}`);
  return { ws: next, engagementId: e.id };
}

/** Edit engagement economics or effort. Effort changes rescale non-fixed open tasks. */
export function updateEngagement(
  ws: Workspace,
  role: Role,
  id: string,
  patch: Partial<Pick<Engagement, "fee" | "probability" | "effortOverrideMinutes" | "dueDate" | "eligibility" | "eligibilityNote" | "decision" | "directCost" | "leadId" | "name">>,
): Workspace {
  if (role.kind !== "manager") throw new WorkflowError("Only a manager can edit engagements.");
  const e = ws.engagements.find((x) => x.id === id);
  if (!e) throw new WorkflowError("Engagement not found.");
  if (patch.fee !== undefined && patch.fee !== null && (!Number.isFinite(patch.fee) || patch.fee < 0)) throw new WorkflowError("Fee must be zero or more.");
  if (patch.directCost !== undefined && (!Number.isFinite(patch.directCost) || patch.directCost < 0)) throw new WorkflowError("Direct cost must be zero or more.");
  if (patch.probability !== undefined && patch.probability !== null && (!(patch.probability >= 0) || patch.probability > 1)) throw new WorkflowError("Chance of signing must be between 0% and 100%.");
  if (patch.effortOverrideMinutes !== undefined && patch.effortOverrideMinutes !== null && (!Number.isFinite(patch.effortOverrideMinutes) || patch.effortOverrideMinutes <= 0)) throw new WorkflowError("Effort must be above zero.");
  const ne = { ...e, ...patch, feeSource: patch.fee !== undefined ? ("owner" as const) : e.feeSource };
  let next: Workspace = { ...ws, engagements: ws.engagements.map((x) => (x.id === id ? ne : x)) };
  if (patch.effortOverrideMinutes !== undefined) {
    const tpl = ws.templates.find((t) => t.id === e.templateId);
    if (tpl) {
      const mins = scaledMinutes(tpl, patch.effortOverrideMinutes);
      next = { ...next, tasks: next.tasks.map((t) => (t.engagementId === id && t.state !== "done" ? { ...t, estimateMinutes: mins.get(t.key) ?? t.estimateMinutes } : t)) };
    }
  }
  const fields = Object.keys(patch).join(", ");
  next = audit(next, roleLabel(ws, role), "Edited engagement", `${e.name}: ${fields}`);
  return next;
}

export function updateTaskEstimate(ws: Workspace, role: Role, taskId: string, minutes: number): Workspace {
  if (role.kind !== "manager") throw new WorkflowError("Only a manager can change estimates.");
  if (!Number.isFinite(minutes) || minutes < 0) throw new WorkflowError("Estimate must be zero or more.");
  const t = ws.tasks.find((x) => x.id === taskId);
  if (!t) throw new WorkflowError("Task not found.");
  let next = patchTask(ws, taskId, (x) => ({ ...x, estimateMinutes: Math.round(minutes) }));
  // A per-task edit means the total is now the sum of tasks, not a scaled override.
  const total = next.tasks.filter((x) => x.engagementId === t.engagementId && x.actor === "staff").reduce((s, x) => s + x.estimateMinutes, 0);
  next = { ...next, engagements: next.engagements.map((e) => (e.id === t.engagementId ? { ...e, effortOverrideMinutes: total } : e)) };
  return audit(next, roleLabel(ws, role), "Edited task estimate", `${t.name}: ${Math.round(minutes)} min`);
}

/* ----- Intake review: staff analyze and recommend, the owner approves ----- */

export function submitIntakeReview(
  ws: Workspace,
  role: Role,
  engagementId: string,
  r: { recommendation: "take-on" | "decline" | "more-info"; summary: string; checks?: { changedAdvisorsOften: boolean; ignoredPastAdvice: boolean } },
): Workspace {
  if (role.kind === "client") throw new WorkflowError("Not allowed.");
  const e = ws.engagements.find((x) => x.id === engagementId);
  if (!e) throw new WorkflowError("Prospect not found.");
  if (!["prospect", "screening", "deferred"].includes(e.stage)) throw new WorkflowError("Intake review is only for prospects.");
  if (!e.intake) throw new WorkflowError("No intake answers yet.");
  if (e.intakeReview?.status === "approved") throw new WorkflowError("The owner already approved a recommendation.");
  const summary = r.summary.trim();
  if (summary.length < 10) throw new WorkflowError("Write a short summary for the owner.");
  if (summary.length > 600) throw new WorkflowError("Keep the summary under 600 characters.");
  const who = roleLabel(ws, role);
  const review = { recommendation: r.recommendation, summary, byId: role.employeeId, at: stamp(ws), status: "submitted" as const, checks: r.checks ?? { changedAdvisorsOften: false, ignoredPastAdvice: false }, ownerNote: null, decidedAt: null };
  let next: Workspace = {
    ...ws,
    engagements: ws.engagements.map((x) => (x.id === engagementId ? { ...x, intakeReview: review, stage: x.stage === "prospect" ? "screening" : x.stage } : x)),
  };
  next = audit(next, who, "Intake recommendation submitted", `${e.name}: ${r.recommendation}`);
  const owner = ws.employees.find((x) => x.isOwner);
  if (owner && owner.id !== role.employeeId)
    next = notify(next, { to: { kind: "employee", id: owner.id }, channel: "in-app", text: `${who} recommends: ${r.recommendation}. Waiting for your approval.`, key: `intake:${engagementId}:${next.audit[0].id}` });
  return next;
}

export function decideIntakeReview(ws: Workspace, role: Role, engagementId: string, approve: boolean, note = ""): Workspace {
  if (role.kind !== "manager") throw new WorkflowError("Only the owner approves intake recommendations.");
  const e = ws.engagements.find((x) => x.id === engagementId);
  if (!e?.intakeReview || e.intakeReview.status !== "submitted") throw new WorkflowError("No recommendation waiting for approval.");
  if (!approve && !note.trim()) throw new WorkflowError("Say what the reviewer should look at again.");
  const rev = e.intakeReview;
  const eligibility = !approve ? e.eligibility : rev.recommendation === "decline" ? "ineligible" : rev.recommendation === "more-info" ? "needs-review" : "eligible";
  let next: Workspace = {
    ...ws,
    engagements: ws.engagements.map((x) =>
      x.id === engagementId
        ? {
            ...x,
            eligibility,
            eligibilityNote: approve ? rev.summary : x.eligibilityNote,
            intakeReview: { ...rev, status: approve ? "approved" : "returned", ownerNote: note.trim() || null, decidedAt: stamp(ws) },
          }
        : x,
    ),
  };
  next = audit(next, roleLabel(ws, role), approve ? "Approved intake recommendation" : "Returned intake recommendation", `${e.name}: ${rev.recommendation}${note ? `. ${note.trim()}` : ""}`);
  next = notify(next, { to: { kind: "employee", id: rev.byId }, channel: "in-app", text: approve ? `Owner approved your recommendation (${rev.recommendation}).` : `Owner sent your recommendation back: ${note.trim()}`, key: `intake-decision:${engagementId}:${next.audit[0].id}` });
  return next;
}
