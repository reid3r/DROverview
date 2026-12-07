/**
 * Domain model. Units: money in whole US dollars, effort in minutes, dates as ISO yyyy-mm-dd.
 * Unknown values are null, never 0.
 */

export type ISODate = string;
export type SourceCategory = "interview" | "owner" | "synthetic" | "observed" | "derived";

export interface Skill {
  id: string;
  name: string;
  description: string;
}

export interface Employee {
  id: string;
  name: string;
  role: string;
  skills: string[];
  /** Paid hours per week. */
  weeklyHours: number;
  /** Share of paid hours available for client work (rest: admin, training, firm management). */
  productiveShare: number;
  /** Loaded cost per hour (salary + benefits) for long-run views. Synthetic in the demo. */
  loadedHourlyCost: number;
  /** Working weekdays, 1 = Monday ... 5 = Friday. */
  workdays: number[];
  timeOff: { date: ISODate; hours: number }[];
  isOwner?: boolean;
  active: boolean;
}

export type TaskActor = "staff" | "client";

export interface TemplateTask {
  key: string;
  name: string;
  actor: TaskActor;
  /** Skill required (staff tasks). */
  skill: string | null;
  minutes: number; // staff effort; client tasks 0
  /** Fixed tasks do not scale when the total estimate changes. */
  fixed: boolean;
  dependsOn: string[];
  /** Client request details for client tasks. */
  request?: { kind: RequestKind; instructions: string; options?: string[] };
  /** Working days after engagement start this is due (null = no default). */
  dueOffsetDays: number | null;
}

export type ServiceType = "compliance" | "advisory" | "mixed" | "custom";

export interface EngagementTemplate {
  id: string;
  name: string;
  serviceType: ServiceType;
  version: number;
  description: string;
  defaultFee: number | null;
  defaultDirectCost: number;
  tasks: TemplateTask[];
  source: SourceCategory;
}

export type ClientStatus = "prospect" | "active" | "archived";

export interface Client {
  id: string;
  name: string; // fictional
  kind: "individual" | "business";
  status: ClientStatus;
  inquiryDate: ISODate;
  referral: string | null;
  notes: string;
}

export type EngagementStage =
  | "prospect" // inquiry received
  | "screening" // intake under review
  | "proposal" // selected by plan; proposal pending client decision
  | "active" // signed, work in progress
  | "completed"
  | "deferred"
  | "referred"
  | "declined" // client declined proposal
  | "canceled";

export const OPEN_STAGES: EngagementStage[] = ["prospect", "screening"];

/** Answers from the firm's intake questionnaire (structure only; demo answers are fictional). */
export interface IntakeAnswers {
  returnTypes: string[]; // 1040, 1065, 1120, 1120S
  incomeRange: "under-100k" | "100k-250k" | "250k-500k" | "500k-1m" | "over-1m" | null;
  incomeSources: string[];
  employees: number | null;
  familyEmployees: boolean | null;
  assets: string[];
  recentTransactions: boolean | null;
  upcomingEvents: string[];
  currentStrategy: string;
  hasAdvisor: boolean | null;
  advisorContact: "never" | "yearly" | "quarterly" | "ongoing" | null;
  goal: string;
}

/** Staff analyze the intake and recommend; the owner approves or sends it back. */
export interface IntakeReview {
  recommendation: "take-on" | "decline" | "more-info";
  summary: string;
  byId: string;
  at: string;
  status: "submitted" | "approved" | "returned";
  /** What the reviewer learned talking to the prospect (not on the form). */
  checks: { changedAdvisorsOften: boolean; ignoredPastAdvice: boolean };
  ownerNote: string | null;
  decidedAt: string | null;
}

export interface Engagement {
  id: string;
  clientId: string;
  name: string;
  templateId: string | null;
  templateVersion: number | null;
  serviceType: ServiceType;
  stage: EngagementStage;
  fee: number | null;
  feeSource: SourceCategory;
  directCost: number;
  /** Probability the prospect signs if proposed (null = assume 1, shown as unknown). */
  probability: number | null;
  /** Total staff effort override in minutes; null = template sum. */
  effortOverrideMinutes: number | null;
  dueDate: ISODate | null;
  eligibility: "eligible" | "ineligible" | "needs-review";
  eligibilityNote: string;
  decision: "auto" | "force-in" | "force-out";
  offerGroup: string | null;
  leadId: string | null;
  startDate: ISODate | null;
  createdAt: string;
  completedAt: string | null;
  intake: IntakeAnswers | null;
  intakeReview: IntakeReview | null;
}

export type TaskState =
  | "not-ready" // waiting on predecessors
  | "waiting-client" // client request open
  | "ready" // can be worked
  | "in-progress"
  | "in-review" // client submission waiting for staff review
  | "done"
  | "blocked" // flagged issue
  | "canceled";

export type RequestKind = "document" | "question" | "decision" | "link";

export interface Task {
  id: string;
  engagementId: string;
  key: string; // template key
  name: string;
  actor: TaskActor;
  skill: string | null;
  estimateMinutes: number;
  actualMinutes: number;
  state: TaskState;
  assigneeId: string | null;
  locked: boolean;
  dueDate: ISODate | null;
  dependsOn: string[]; // task ids
  blockedReason: string | null;
  request: ClientRequest | null;
  /** Scheduled hours by date from the last applied schedule. */
  scheduled: Record<ISODate, number>;
  history: TaskEvent[];
}

export interface ClientRequest {
  kind: RequestKind;
  title: string;
  instructions: string;
  options?: string[];
  submission: { at: string; fileName?: string; answer?: string; choice?: string } | null;
  returnReason: string | null;
}

export interface TaskEvent {
  at: string; // ISO timestamp
  state: TaskState;
  by: string; // actor label
  note?: string;
}

export interface NotificationItem {
  id: string;
  at: string;
  to: { kind: "client" | "employee"; id: string };
  channel: "in-app" | "email-simulated";
  text: string;
  key: string; // idempotency key
  read: boolean;
}

export interface AuditEvent {
  id: string;
  at: string;
  actor: string;
  action: string;
  detail: string;
}

export interface Assumption {
  key: string;
  label: string;
  value: number;
  unit: string;
  source: SourceCategory;
  notes: string;
  updatedAt: string;
}

export interface PlanSettings {
  /** Rolling planning horizon in calendar months (the first one partial). */
  horizonMonths: number;
  /** Share of productive hours held back for urgent work and advisory reserve. */
  reserveShare: number;
  capacityMode: "qualified" | "pooled";
  chargeLabor: boolean;
  baseline: "first-come" | "highest-value-per-hour" | "none";
  /** Cost of one extra hour of capacity (overtime, contractor or hire), entered by the owner. Unset means the illustrative default. */
  extraHourCost?: number;
}

export interface ScreeningSettings {
  /** Reserved for owner-defined screening rules. */
  enabled: boolean;
}

export interface ReminderSettings {
  firstAfterDays: number;
  everyDays: number;
  maxReminders: number;
  quietWeekends: boolean;
}

export interface ScenarioOverrides {
  engagements: Record<string, Partial<Pick<Engagement, "fee" | "probability" | "effortOverrideMinutes" | "decision" | "eligibility">>>;
  employees: Record<string, Partial<Pick<Employee, "weeklyHours" | "productiveShare">>>;
  plan: Partial<PlanSettings>;
}

export interface Scenario {
  id: string;
  name: string;
  createdAt: string;
  overrides: ScenarioOverrides;
  lastRun: PlanRun | null;
}

export interface PlanRun {
  id: string;
  at: string;
  inputHash: string;
  scenarioId: string;
  status: string;
  message: string;
  objective: number;
  selectedIds: string[];
  baseline: { policy: string; selectedIds: string[]; objective: number; feasible: boolean; note: string } | null;
  outcomes: {
    id: string;
    selected: boolean;
    kind: string;
    reason: string;
    flipDelta: number | null;
    extraHours: { resourceId: string; hours: number }[] | null;
    value: number;
    hours: number;
    /** Chosen start month label for strategy work (null when timing is fixed). */
    start: string | null;
  }[];
  usage: { id: string; name: string; capacity: number; used: number; committedUse: number; slack: number; binding: boolean }[];
  alternative: string[] | null;
  shortfall: { resourceId: string; hours: number }[] | null;
  solves: number;
  millis: number;
  mode: PlanSettings["capacityMode"];
}

export interface ScheduleRun {
  id: string;
  at: string;
  inputHash: string;
  status: string;
  message: string;
  days: ISODate[];
  plans: { id: string; assignee: string | null; hoursByDay: number[]; finishDay: number | null; carriedHours: number; lateDays: number; reassigned: boolean; pastDue?: boolean }[];
  /** capacityByDay: the exact daily hours the model used (net of time off and the reserve). */
  load: { id: string; byDay: number[]; total: number; capacity: number; capacityByDay?: number[] }[];
  issues: { kind: string; taskIds: string[]; message: string }[];
  blocked: { id: string; reason: string }[];
  millis: number;
  appliedAt: string | null;
  /** Steps whose proposed assignment the owner approved. Set on approval. */
  approvedIds?: string[];
  /** True when only some proposed changes were approved: the mix has not been re-checked by the solver. */
  partial?: boolean;
}

export interface Workspace {
  schemaVersion: number;
  firmName: string;
  today: ISODate;
  skills: Skill[];
  employees: Employee[];
  templates: EngagementTemplate[];
  clients: Client[];
  engagements: Engagement[];
  tasks: Task[];
  notifications: NotificationItem[];
  audit: AuditEvent[];
  assumptions: Assumption[];
  plan: PlanSettings;
  reminders: ReminderSettings;
  screening: ScreeningSettings;
  scenarios: Scenario[];
  activeScenarioId: string; // "live" = operational data
  liveRun: PlanRun | null;
  lastSchedule: ScheduleRun | null;
}

export type Role =
  | { kind: "manager"; employeeId: string }
  | { kind: "staff"; employeeId: string }
  | { kind: "client"; clientId: string };
