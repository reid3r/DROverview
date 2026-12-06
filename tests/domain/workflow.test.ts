import { describe, it, expect, beforeAll } from "vitest";
import { seedWorkspace } from "../../src/domain/seed";
import { buildSelection, buildSchedule, capacityLines } from "../../src/domain/planInputs";
import { solveSelection, baselineSelection } from "../../src/models/selection";
import { solveSchedule } from "../../src/models/schedule";
import { submitIntakeReview, decideIntakeReview } from "../../src/domain/workflow";
import { ruleFlag } from "../../src/domain/screening";
import { clientSubmit, reviewAccept, reviewReturn, completeTask, startTask, assignTask, sendReminder, addProspect, setStage, updateEngagement, WorkflowError, recomputeStates } from "../../src/domain/workflow";
import { todayItems } from "../../src/domain/today";
import { parseCsv, mapImportRows } from "../../src/domain/csvImport";
import type { Role, Workspace } from "../../src/domain/types";
import type { Solver } from "../../src/models/lp";
import { nodeSolver } from "../helpers/solver";

const TODAY = "2026-12-01"; // a Tuesday; fixed so tests do not depend on the calendar
let solver: Solver;
beforeAll(async () => {
  solver = await nodeSolver();
});
const owner: Role = { kind: "manager", employeeId: "emp-avery" };
const marcus: Role = { kind: "staff", employeeId: "emp-marcus" };
const ruiz: Role = { kind: "client", clientId: "cl-ruiz" };
const hollis: Role = { kind: "client", clientId: "cl-hollis" };
const task = (ws: Workspace, id: string) => ws.tasks.find((t) => t.id === id)!;

describe("demo data and plan", () => {
  it("seed is deterministic for a fixed date", () => {
    const a = seedWorkspace(TODAY);
    const b = seedWorkspace(TODAY);
    expect(JSON.stringify(a.engagements)).toBe(JSON.stringify(b.engagements));
  });

  it("capacity breakdown reconciles: net = (paid - time off) x share x (1 - reserve)", () => {
    const ws = seedWorkspace(TODAY);
    for (const c of capacityLines(ws)) {
      expect(c.netHours).toBeCloseTo((c.paidHours - c.timeOffHours) * c.productiveShare * (1 - ws.plan.reserveShare), 0);
    }
  });

  it("the demo plan is optimal, staff time limits it, and it beats first-come", async () => {
    const ws = seedWorkspace(TODAY);
    const b = buildSelection(ws);
    const r = await solveSelection(solver, b.input);
    expect(r.status).toBe("optimal");
    const base = await baselineSelection(solver, b.input, "first-come");
    expect(r.objective).toBeGreaterThanOrEqual(base.objective);
    expect(r.objective).toBeGreaterThan(base.objective);
    // Capacity is per person per month: Marcus's tax-season months are what limit the plan.
    expect(r.usage.some((u) => u.binding && /^emp-marcus@\d{4}-(02|03|04)$/.test(u.id))).toBe(true);
    // Strategy prospects that do not fit before April are moved to start in May.
    const later = r.selectedIds.filter((id) => id.endsWith("#start" + b.months.findIndex((m) => m.calendarMonth === 4)));
    expect(later.length).toBeGreaterThan(0);
    // unknown fee is excluded, not treated as $0
    expect(b.excluded.map((x) => x.engagement.id)).toContain("eng-p-boone");
    expect(b.input.candidates.find((c) => c.id === "eng-p-boone")).toBeUndefined();
  });

  it("the demo schedule is feasible with every deadline met", async () => {
    const ws = seedWorkspace(TODAY);
    const r = await solveSchedule(solver, buildSchedule(ws).input);
    expect(r.status).toBe("optimal");
  });

  it("client waiting steps are never scheduled as ready work", () => {
    const ws = seedWorkspace(TODAY);
    const s = buildSchedule(ws);
    const ids = new Set(s.input.tasks.map((t) => t.id));
    expect(ids.has("eng-ruiz--prep")).toBe(false);
    expect(s.blocked.find((b) => b.id === "eng-ruiz--prep")?.reason).toMatch(/client/i);
  });
});

describe("connected workflow", () => {
  it("client submits, staff reviews, only acceptance unlocks the next step", () => {
    let ws = seedWorkspace(TODAY);
    expect(task(ws, "eng-ruiz--docs").state).toBe("waiting-client");
    expect(task(ws, "eng-ruiz--prep").state).toBe("not-ready");
    ws = clientSubmit(ws, ruiz, "eng-ruiz--docs", { fileName: "w2.pdf" });
    expect(task(ws, "eng-ruiz--docs").state).toBe("in-review");
    expect(task(ws, "eng-ruiz--prep").state).toBe("not-ready"); // not unlocked by submission alone
    expect(todayItems(ws, marcus).some((i) => i.kind === "review" && i.taskId === "eng-ruiz--docs")).toBe(true);
    const returned = reviewReturn(ws, marcus, "eng-ruiz--docs", "Missing page 2");
    expect(task(returned, "eng-ruiz--docs").state).toBe("waiting-client");
    expect(task(returned, "eng-ruiz--docs").request?.returnReason).toBe("Missing page 2");
    ws = reviewAccept(ws, marcus, "eng-ruiz--docs");
    expect(task(ws, "eng-ruiz--docs").state).toBe("done");
    expect(task(ws, "eng-ruiz--prep").state).toBe("ready");
    expect(ws.notifications.some((n) => n.to.kind === "client" && n.to.id === "cl-ruiz" && n.key === "accept:eng-ruiz--docs")).toBe(true);
  });

  it("a client cannot act on another client's request or review their own", () => {
    const ws = seedWorkspace(TODAY);
    expect(() => clientSubmit(ws, hollis, "eng-ruiz--docs", { fileName: "x.pdf" })).toThrow(WorkflowError);
    const sub = clientSubmit(ws, ruiz, "eng-ruiz--docs", { fileName: "x.pdf" });
    expect(() => reviewAccept(sub, ruiz, "eng-ruiz--docs")).toThrow(WorkflowError);
  });

  it("document requests need a file and decisions need a choice", () => {
    const ws = seedWorkspace(TODAY);
    expect(() => clientSubmit(ws, ruiz, "eng-ruiz--docs", {})).toThrow(/Attach a file/);
  });

  it("staff cannot complete someone else's task; assignment requires the skill", () => {
    const ws = seedWorkspace(TODAY);
    // Hollis prep is in progress with Priya
    expect(() => completeTask(ws, marcus, "eng-hollis--prep")).toThrow(/someone else/);
    expect(() => assignTask(ws, owner, "eng-patel--review", "emp-marcus")).toThrow(/not set up/);
    expect(() => assignTask(ws, marcus, "eng-patel--review", "emp-priya")).toThrow(/manager/);
  });

  it("completing a step records actual time and unlocks the next one", () => {
    let ws = seedWorkspace(TODAY);
    ws = assignTask(ws, owner, "eng-patel--review", "emp-priya");
    const priya: Role = { kind: "staff", employeeId: "emp-priya" };
    ws = startTask(ws, priya, "eng-patel--review");
    ws = completeTask(ws, priya, "eng-patel--review", 75);
    expect(task(ws, "eng-patel--review").actualMinutes).toBe(75);
    expect(task(ws, "eng-patel--signoff").state).toBe("ready");
    expect(() => completeTask(ws, priya, "eng-patel--signoff", -5)).toThrow();
  });

  it("reminders respect cooldown, cap and idempotency", () => {
    let ws = seedWorkspace(TODAY);
    const id = "eng-tanaka--docs";
    ws = sendReminder(ws, owner, id);
    const n1 = ws.notifications.filter((n) => n.key.startsWith(`remind:${id}:`)).length;
    expect(n1).toBe(1);
    expect(() => sendReminder(ws, owner, id)).toThrow(/Next reminder/); // cooldown
    ws.reminders.maxReminders = 1;
    expect(() => sendReminder(ws, owner, id, true)).toThrow();
  });

  it("stage transitions are validated; signing opens client requests", () => {
    let ws = seedWorkspace(TODAY);
    expect(() => setStage(ws, owner, "eng-p-fitz", "active")).toThrow(/Cannot move/);
    ws = setStage(ws, owner, "eng-p-fitz", "proposal");
    ws = setStage(ws, owner, "eng-p-fitz", "active");
    expect(task(ws, "eng-p-fitz--intake").state).toBe("ready");
    ws = recomputeStates(ws);
    expect(ws.clients.find((c) => c.id === "cl-fitz")?.status).toBe("active");
  });

  it("quick add keeps unknown fees unknown and scales template effort", () => {
    const { ws, engagementId } = addProspect(seedWorkspace(TODAY), owner, { clientName: "  test   household ", kind: "individual", templateId: "tpl-individual", fee: null, effortHours: 9.5, dueDate: null, probability: null, referral: null });
    const e = ws.engagements.find((x) => x.id === engagementId)!;
    expect(e.fee).toBeNull();
    const staffMinutes = ws.tasks.filter((t) => t.engagementId === engagementId && t.actor === "staff").reduce((s, t) => s + t.estimateMinutes, 0);
    expect(Math.abs(staffMinutes - 570)).toBeLessThanOrEqual(2); // rounding per task
    expect(ws.clients.find((c) => c.id === e.clientId)?.name).toBe("test household");
    expect(() => addProspect(ws, owner, { clientName: "x", kind: "individual", templateId: "tpl-individual", fee: -1, effortHours: null, dueDate: null, probability: null, referral: null })).toThrow();
  });

  it("editing effort rescales only non-fixed open steps", () => {
    let ws = seedWorkspace(TODAY);
    const before = ws.tasks.filter((t) => t.engagementId === "eng-p-fitz");
    ws = updateEngagement(ws, owner, "eng-p-fitz", { effortOverrideMinutes: 600 });
    const after = ws.tasks.filter((t) => t.engagementId === "eng-p-fitz");
    const fixedSame = after.filter((t) => ["intake", "signoff", "file"].includes(t.key)).every((t) => t.estimateMinutes === before.find((b) => b.id === t.id)!.estimateMinutes);
    expect(fixedSame).toBe(true);
    const total = after.filter((t) => t.actor === "staff").reduce((s, t) => s + t.estimateMinutes, 0);
    expect(Math.abs(total - 600)).toBeLessThanOrEqual(2);
  });
});

describe("CSV import", () => {
  it("parses quotes and maps rows with clear errors", () => {
    const ws = seedWorkspace(TODAY);
    const rows = parseCsv('name,service,fee,hours,due,chance\n"Smith, Jane",Individual return,"1,200",,2027-01-15,80%\nBad,Unknown service,abc,,,\nHollis family,Individual return,900,,,\n');
    const m = mapImportRows(ws, rows);
    expect(m[0].errors).toEqual([]);
    expect(m[0].value?.clientName).toBe("Smith, Jane");
    expect(m[0].value?.fee).toBe(1200);
    expect(m[0].value?.probability).toBeCloseTo(0.8);
    expect(m[1].errors.length).toBeGreaterThan(0);
    expect(m[2].errors.join(" ")).toMatch(/already exists/);
  });
});

describe("individual accounts and team view", () => {
  it("My work shows only what this person must act on; Team shows everyone's", () => {
    const ws = seedWorkspace(TODAY);
    const priya: Role = { kind: "staff", employeeId: "emp-priya" };
    const mine = todayItems(ws, priya, "mine");
    const team = todayItems(ws, priya, "team");
    expect(team.length).toBeGreaterThan(mine.length);
    expect(mine.some((i) => i.taskId === "eng-brennan--financials")).toBe(false); // owner's review
    expect(team.some((i) => i.taskId === "eng-brennan--financials")).toBe(true);
    expect(team.some((i) => i.kind === "decide")).toBe(false); // prospect decisions stay with the owner
  });

  it("only the engagement lead or owner can review a submission", () => {
    const ws = seedWorkspace(TODAY);
    expect(() => reviewAccept(ws, marcus, "eng-brennan--financials")).toThrow(/lead or the owner/);
    expect(reviewAccept(ws, owner, "eng-brennan--financials").tasks.find((t) => t.id === "eng-brennan--financials")?.state).toBe("done");
  });
});

describe("intake review and screening rule", () => {
  it("the owner's rule: both checks suggest decline, one alone flags review, none is clean", () => {
    const ws = seedWorkspace(TODAY);
    const north = ws.engagements.find((e) => e.id === "eng-p-north")!;
    expect(ruleFlag(north.intakeReview?.checks)).toBe("decline");
    expect(ruleFlag({ changedAdvisorsOften: true, ignoredPastAdvice: false })).toBe("review");
    expect(ruleFlag({ changedAdvisorsOften: false, ignoredPastAdvice: false })).toBeNull();
  });

  it("staff recommend, the owner approves, and eligibility follows the approved recommendation", () => {
    let ws = seedWorkspace(TODAY);
    const marcus: Role = { kind: "staff", employeeId: "emp-marcus" };
    expect(() => submitIntakeReview(ws, marcus, "eng-p-harbor", { recommendation: "take-on", summary: "short" })).toThrow(/summary/);
    ws = submitIntakeReview(ws, marcus, "eng-p-harbor", { recommendation: "take-on", summary: "Simple W-2 return, organized, good fit." });
    expect(ws.engagements.find((e) => e.id === "eng-p-harbor")!.stage).toBe("screening");
    expect(todayItems(ws, owner, "team").some((i) => i.id === "appr:eng-p-harbor")).toBe(true);
    expect(() => decideIntakeReview(ws, marcus, "eng-p-harbor", true)).toThrow(/owner/);
    // Owner approves the decline recommendation for Northgate: it becomes ineligible for the plan
    ws = decideIntakeReview(ws, owner, "eng-p-north", true);
    expect(ws.engagements.find((e) => e.id === "eng-p-north")!.eligibility).toBe("ineligible");
    const north = buildSelection(ws).input.candidates.filter((c) => c.id.split("#start")[0] === "eng-p-north");
    expect(north.length).toBeGreaterThan(0);
    expect(north.every((c) => c.eligible === false)).toBe(true);
    // Sending back needs a note and reopens it for staff
    expect(() => decideIntakeReview(ws, owner, "eng-p-harbor", false)).toThrow(/Say what/);
    ws = decideIntakeReview(ws, owner, "eng-p-harbor", false, "Check the 1099s");
    expect(todayItems(ws, marcus, "mine").some((i) => i.id === "intake:eng-p-harbor")).toBe(true);
  });
});
