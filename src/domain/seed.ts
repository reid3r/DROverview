import { ASSUMPTIONS as A } from "./assumptions";
/**
 * Fictional demonstration workspace. Every person, client, fee and effort figure here is
 * synthetic and labeled as such. Nothing is taken from a real firm's records.
 */
import type {
  Client,
  Employee,
  Engagement,
  EngagementTemplate,
  Task,
  Workspace,
  TaskState,
  Assumption,
  ISODate,
  IntakeAnswers,
  IntakeReview,
} from "./types";
import { addWorkdays, nextWorkday, addDays, workdaysFrom } from "./dates";
import { instantiateTasks, recomputeStates } from "./workflow";

export const SCHEMA_VERSION = 6;

export const SKILLS = [
  { id: "admin", name: "Client coordination", description: "Engagement letters, scheduling, filing and sending copies." },
  { id: "prep", name: "Return preparation", description: "Preparing returns and workpapers." },
  { id: "review", name: "Technical review", description: "Second-person review of prepared work." },
  { id: "planning", name: "Strategy drafting", description: "Drafting tax planning strategies for owner approval." },
  { id: "advisory", name: "Client strategy meetings", description: "Discovery and planning meetings led by the owner." },
  { id: "signoff", name: "Owner approval", description: "Final review and approval. Owner only." },
];

export function seedTemplates(): EngagementTemplate[] {
  return [
    {
      id: "tpl-individual",
      name: "Individual return",
      serviceType: "compliance",
      version: 1,
      description: "Personal income tax return with a technical review and owner sign-off.",
      defaultFee: 1800,
      defaultDirectCost: 25,
      source: "synthetic",
      tasks: [
        { key: "intake", name: "Engagement letter and intake call", actor: "staff", skill: "admin", minutes: 30, fixed: true, dependsOn: [], dueOffsetDays: 2 },
        { key: "docs", name: "Upload tax documents", actor: "client", skill: null, minutes: 0, fixed: true, dependsOn: ["intake"], dueOffsetDays: 7, request: { kind: "document", instructions: "Upload your W-2s, 1099s and last year's return. Photos are fine if they are readable." } },
        { key: "prep", name: "Prepare return", actor: "staff", skill: "prep", minutes: 240, fixed: false, dependsOn: ["docs"], dueOffsetDays: 12 },
        { key: "review", name: "Technical review", actor: "staff", skill: "review", minutes: 60, fixed: false, dependsOn: ["prep"], dueOffsetDays: 14 },
        { key: "signoff", name: "Owner approval", actor: "staff", skill: "signoff", minutes: 30, fixed: true, dependsOn: ["review"], dueOffsetDays: 15 },
        { key: "approve", name: "Approve return for filing", actor: "client", skill: null, minutes: 0, fixed: true, dependsOn: ["signoff"], dueOffsetDays: 18, request: { kind: "decision", instructions: "Review the return summary and approve it for e-filing, or tell us what to check.", options: ["Approve for filing", "I have a question"] } },
        { key: "file", name: "File and send copies", actor: "staff", skill: "admin", minutes: 20, fixed: true, dependsOn: ["approve"], dueOffsetDays: 19 },
      ],
    },
    {
      id: "tpl-business",
      name: "Business return",
      serviceType: "compliance",
      version: 1,
      description: "Partnership or S corporation return from client books.",
      defaultFee: 4500,
      defaultDirectCost: 60,
      source: "synthetic",
      tasks: [
        { key: "intake", name: "Engagement letter and intake call", actor: "staff", skill: "admin", minutes: 45, fixed: true, dependsOn: [], dueOffsetDays: 2 },
        { key: "books", name: "Share year-end books and statements", actor: "client", skill: null, minutes: 0, fixed: true, dependsOn: ["intake"], dueOffsetDays: 8, request: { kind: "link", instructions: "Share access to your bookkeeping file, or upload the trial balance and bank statements." } },
        { key: "prep", name: "Prepare business return", actor: "staff", skill: "prep", minutes: 600, fixed: false, dependsOn: ["books"], dueOffsetDays: 16 },
        { key: "review", name: "Technical review", actor: "staff", skill: "review", minutes: 120, fixed: false, dependsOn: ["prep"], dueOffsetDays: 18 },
        { key: "signoff", name: "Owner approval", actor: "staff", skill: "signoff", minutes: 60, fixed: true, dependsOn: ["review"], dueOffsetDays: 19 },
        { key: "approve", name: "Approve return for filing", actor: "client", skill: null, minutes: 0, fixed: true, dependsOn: ["signoff"], dueOffsetDays: 21, request: { kind: "decision", instructions: "Approve the return for filing, or tell us what to check.", options: ["Approve for filing", "I have a question"] } },
        { key: "file", name: "File and send K-1s", actor: "staff", skill: "admin", minutes: 30, fixed: true, dependsOn: ["approve"], dueOffsetDays: 22 },
      ],
    },
    {
      id: "tpl-strategy",
      name: "Tax strategy plan",
      serviceType: "advisory",
      version: 1,
      description: "Owner-led planning engagement with a written strategy memo and implementation help.",
      defaultFee: 18000,
      defaultDirectCost: 150,
      source: "synthetic",
      tasks: [
        { key: "discovery", name: "Discovery meeting", actor: "staff", skill: "advisory", minutes: 90, fixed: true, dependsOn: [], dueOffsetDays: 3 },
        { key: "financials", name: "Upload financial statements", actor: "client", skill: null, minutes: 0, fixed: true, dependsOn: ["discovery"], dueOffsetDays: 8, request: { kind: "document", instructions: "Upload the last two years of returns and current-year profit and loss." } },
        { key: "analysis", name: "Draft tax strategies", actor: "staff", skill: "planning", minutes: 480, fixed: false, dependsOn: ["financials"], dueOffsetDays: 15 },
        { key: "memo", name: "Draft strategy memo", actor: "staff", skill: "prep", minutes: 180, fixed: false, dependsOn: ["analysis"], dueOffsetDays: 17 },
        { key: "signoff", name: "Owner review and approval", actor: "staff", skill: "signoff", minutes: 120, fixed: false, dependsOn: ["memo"], dueOffsetDays: 18 },
        { key: "choose", name: "Choose strategies to implement", actor: "client", skill: null, minutes: 0, fixed: true, dependsOn: ["signoff"], dueOffsetDays: 22, request: { kind: "decision", instructions: "Read the memo and choose which strategies to move forward with.", options: ["Move forward with all", "Move forward with some", "Schedule a call first"] } },
        { key: "implement", name: "Implementation support", actor: "staff", skill: "prep", minutes: 240, fixed: false, dependsOn: ["choose"], dueOffsetDays: 28 },
        { key: "final", name: "Owner final approval", actor: "staff", skill: "signoff", minutes: 30, fixed: true, dependsOn: ["implement"], dueOffsetDays: 30 },
      ],
    },
    {
      id: "tpl-mixed",
      name: "Return plus planning",
      serviceType: "mixed",
      version: 1,
      description: "Individual return with a planning session for the year ahead.",
      defaultFee: 6500,
      defaultDirectCost: 40,
      source: "synthetic",
      tasks: [
        { key: "intake", name: "Engagement letter and intake call", actor: "staff", skill: "admin", minutes: 30, fixed: true, dependsOn: [], dueOffsetDays: 2 },
        { key: "docs", name: "Upload tax documents", actor: "client", skill: null, minutes: 0, fixed: true, dependsOn: ["intake"], dueOffsetDays: 7, request: { kind: "document", instructions: "Upload your tax documents and any notes on changes this year." } },
        { key: "prep", name: "Prepare return", actor: "staff", skill: "prep", minutes: 300, fixed: false, dependsOn: ["docs"], dueOffsetDays: 12 },
        { key: "review", name: "Technical review", actor: "staff", skill: "review", minutes: 60, fixed: false, dependsOn: ["prep"], dueOffsetDays: 14 },
        { key: "draftplan", name: "Draft planning ideas", actor: "staff", skill: "planning", minutes: 120, fixed: false, dependsOn: ["review"], dueOffsetDays: 15 },
        { key: "planning", name: "Planning session with client", actor: "staff", skill: "advisory", minutes: 60, fixed: true, dependsOn: ["draftplan"], dueOffsetDays: 16 },
        { key: "signoff", name: "Owner approval", actor: "staff", skill: "signoff", minutes: 45, fixed: true, dependsOn: ["planning"], dueOffsetDays: 17 },
        { key: "approve", name: "Approve return for filing", actor: "client", skill: null, minutes: 0, fixed: true, dependsOn: ["signoff"], dueOffsetDays: 20, request: { kind: "decision", instructions: "Approve the return for filing, or tell us what to check.", options: ["Approve for filing", "I have a question"] } },
        { key: "file", name: "File and send copies", actor: "staff", skill: "admin", minutes: 20, fixed: true, dependsOn: ["approve"], dueOffsetDays: 21 },
      ],
    },
    {
      id: "tpl-quarterly",
      name: "Quarterly estimate check",
      serviceType: "advisory",
      version: 1,
      description: "Short review of year-to-date income and the next estimated payment.",
      defaultFee: 1200,
      defaultDirectCost: 0,
      source: "synthetic",
      tasks: [
        { key: "ytd", name: "Upload year-to-date income", actor: "client", skill: null, minutes: 0, fixed: true, dependsOn: [], dueOffsetDays: 4, request: { kind: "document", instructions: "Upload a year-to-date profit and loss or recent pay stubs." } },
        { key: "calc", name: "Estimate calculation", actor: "staff", skill: "prep", minutes: 60, fixed: false, dependsOn: ["ytd"], dueOffsetDays: 7 },
        { key: "advice", name: "Owner approval of estimate", actor: "staff", skill: "signoff", minutes: 30, fixed: true, dependsOn: ["calc"], dueOffsetDays: 8 },
        { key: "confirm", name: "Confirm payment plan", actor: "client", skill: null, minutes: 0, fixed: true, dependsOn: ["advice"], dueOffsetDays: 10, request: { kind: "decision", instructions: "Confirm the estimated payment amount and date.", options: ["Confirm", "I have a question"] } },
      ],
    },
  ];
}

export function seedEmployees(): Employee[] {
  const wd = [1, 2, 3, 4, 5];
  return [
    { id: "emp-avery", name: "Avery Morgan", role: "Owner and lead advisor", skills: ["advisory", "signoff"], weeklyHours: 50, productiveShare: 0.4, loadedHourlyCost: 160, workdays: wd, timeOff: [], isOwner: true, active: true },
    { id: "emp-priya", name: "Priya Shah", role: "Senior tax associate", skills: ["prep", "review", "planning", "admin"], weeklyHours: 40, productiveShare: 0.85, loadedHourlyCost: 62, workdays: wd, timeOff: [], active: true },
    { id: "emp-marcus", name: "Marcus Lee", role: "Tax associate", skills: ["prep", "admin"], weeklyHours: 40, productiveShare: 0.85, loadedHourlyCost: 45, workdays: wd, timeOff: [], active: true },
    { id: "emp-jo", name: "Jo Kim", role: "Client coordinator (part time)", skills: ["admin"], weeklyHours: 20, productiveShare: 0.9, loadedHourlyCost: 32, workdays: wd, timeOff: [], active: true },
  ];
}

interface SeedEng {
  id: string;
  client: Omit<Client, "status" | "inquiryDate"> & { inquiryDaysAgo: number };
  template: string;
  stage: Engagement["stage"];
  fee: number | null;
  probability?: number | null;
  effortHours?: number | null;
  eligibility?: Engagement["eligibility"];
  eligibilityNote?: string;
  offerGroup?: string | null;
  name?: string;
  /** For active engagements: started this many workdays ago; task keys already done; current state of the first open task. */
  startedDaysAgo?: number;
  done?: string[];
  inProgress?: string[];
  submitted?: string[];
  lead?: string;
  dueInDays?: number;
  /** Step deadlines: task key -> working day index counted from the first working day of the schedule (0 = that day). */
  stepDue?: Record<string, number>;
  intake?: IntakeAnswers;
  review?: { recommendation: IntakeReview["recommendation"]; summary: string; byId: string; checks?: IntakeReview["checks"] };
}

const IA = (p: Partial<IntakeAnswers>): IntakeAnswers => ({
  returnTypes: ["1040"],
  incomeRange: "250k-500k",
  incomeSources: ["W-2 wages"],
  employees: null,
  familyEmployees: null,
  assets: ["Primary residence"],
  recentTransactions: false,
  upcomingEvents: [],
  currentStrategy: "Nothing specific",
  hasAdvisor: true,
  advisorContact: "yearly",
  goal: "",
  ...p,
});

const SEED: SeedEng[] = [
  // Active commitments
  { id: "eng-hollis", client: { id: "cl-hollis", name: "Hollis family", kind: "individual", referral: "Existing client", notes: "" , inquiryDaysAgo: 40 }, template: "tpl-individual", stage: "active", fee: 1900, startedDaysAgo: 14, done: ["intake", "docs"], inProgress: ["prep"], lead: "emp-priya", dueInDays: 6 },
  { id: "eng-okafor", client: { id: "cl-okafor", name: "Okafor Dental PLLC", kind: "business", referral: "Existing client", notes: "", inquiryDaysAgo: 45 }, template: "tpl-business", stage: "active", fee: 5200, startedDaysAgo: 12, done: ["intake", "books"], lead: "emp-priya", dueInDays: 9, stepDue: { review: 2 } },
  { id: "eng-brennan", client: { id: "cl-brennan", name: "Brennan & Vale LLC", kind: "business", referral: "Existing client", notes: "", inquiryDaysAgo: 30 }, template: "tpl-strategy", stage: "active", fee: 22000, startedDaysAgo: 8, done: ["discovery"], submitted: ["financials"], lead: "emp-avery", dueInDays: 15 },
  { id: "eng-tanaka", client: { id: "cl-tanaka", name: "Mei Tanaka", kind: "individual", referral: "Existing client", notes: "", inquiryDaysAgo: 25 }, template: "tpl-mixed", stage: "active", fee: 6800, startedDaysAgo: 9, done: ["intake"], lead: "emp-priya", dueInDays: 11 },
  { id: "eng-ruiz", client: { id: "cl-ruiz", name: "Daniel Ruiz", kind: "individual", referral: "Existing client", notes: "", inquiryDaysAgo: 20 }, template: "tpl-individual", stage: "active", fee: 1600, startedDaysAgo: 6, done: ["intake"], lead: "emp-marcus", dueInDays: 12 },
  { id: "eng-greenleaf", client: { id: "cl-greenleaf", name: "Greenleaf Bakery Inc.", kind: "business", referral: "Existing client", notes: "", inquiryDaysAgo: 50 }, template: "tpl-strategy", stage: "active", fee: 16500, startedDaysAgo: 16, done: ["discovery", "financials"], inProgress: ["analysis"], lead: "emp-priya", dueInDays: 8, stepDue: { signoff: 3 } },
  { id: "eng-patel", client: { id: "cl-patel", name: "Nikhil and Asha Patel", kind: "individual", referral: "Existing client", notes: "", inquiryDaysAgo: 22 }, template: "tpl-individual", stage: "active", fee: 2400, startedDaysAgo: 11, done: ["intake", "docs", "prep"], lead: "emp-marcus", dueInDays: 4, stepDue: { signoff: 1 } },
  { id: "eng-sato", client: { id: "cl-sato", name: "Kenji Sato", kind: "individual", referral: "Existing client", notes: "", inquiryDaysAgo: 18 }, template: "tpl-quarterly", stage: "active", fee: 1200, startedDaysAgo: 3, done: [], lead: "emp-marcus", dueInDays: 7 },
  // Prospects (optional candidates)
  { id: "eng-p-lindqvist", client: { id: "cl-lindqvist", name: "Lindqvist Architects", kind: "business", referral: "Client referral", notes: "Growing practice, two partners.", inquiryDaysAgo: 12 }, template: "tpl-strategy", stage: "screening", fee: 24000, effortHours: null, intake: IA({ returnTypes: ["1120S", "1040"], incomeRange: "500k-1m", incomeSources: ["Self-employment or business income", "W-2 wages"], employees: 6, familyEmployees: false, assets: ["Primary residence", "Taxable brokerage accounts"], upcomingEvents: ["Starting or expanding a business"], currentStrategy: "Retirement plan contributions only", advisorContact: "yearly", goal: "Lower taxes as the practice grows" }), review: { recommendation: "take-on", summary: "Two-partner S corp, steady growth, has acted on past advice. Good fit for a strategy plan.", byId: "emp-priya" } },
  { id: "eng-p-sloane", client: { id: "cl-sloane", name: "Sloane Capital Partners", kind: "business", referral: "Conference contact", notes: "Fund managers; wants year-end planning.", inquiryDaysAgo: 11 }, template: "tpl-strategy", stage: "screening", fee: 15000, effortHours: 17, intake: IA({ returnTypes: ["1065", "1040"], incomeRange: "over-1m", incomeSources: ["Investment income", "Self-employment or business income"], assets: ["Interest in a real estate partnership or other funds", "Private investments"], recentTransactions: true, currentStrategy: "Tax-loss harvesting", advisorContact: "quarterly", goal: "Year-end planning on fund income" }) },
  { id: "eng-p-moreau", client: { id: "cl-moreau", name: "Claire Moreau", kind: "individual", referral: "Website", notes: "Sold rental property this year.", inquiryDaysAgo: 10 }, template: "tpl-mixed", stage: "screening", fee: 7200, intake: IA({ incomeRange: "250k-500k", incomeSources: ["W-2 wages", "Rental or real estate income"], assets: ["Primary residence", "Rental property"], recentTransactions: true, upcomingEvents: ["Sale of a business or real estate"], goal: "Tax on the rental sale" }), review: { recommendation: "take-on", summary: "Sold a rental this year; return plus planning fits. Documents look organized.", byId: "emp-marcus" } },
  { id: "eng-p-abara", client: { id: "cl-abara", name: "Abara Logistics LLC", kind: "business", referral: "Banker referral", notes: "Multi-state payroll.", inquiryDaysAgo: 9 }, template: "tpl-business", stage: "screening", fee: 6800, intake: IA({ returnTypes: ["1120S", "1040"], incomeRange: "500k-1m", incomeSources: ["Self-employment or business income"], employees: 24, familyEmployees: true, assets: ["Commercial real estate"], goal: "Multi-state payroll and filings" }) },
  { id: "eng-p-fitz", client: { id: "cl-fitz", name: "Fitzgerald household", kind: "individual", referral: "Client referral", notes: "Straightforward W-2 return.", inquiryDaysAgo: 8 }, template: "tpl-individual", stage: "prospect", fee: 1500, intake: IA({ incomeRange: "100k-250k", goal: "Straightforward return" }) },
  { id: "eng-p-castillo-full", name: "Tax strategy plan (full)", client: { id: "cl-castillo", name: "Castillo Medical Group", kind: "business", referral: "Attorney referral", notes: "Interested in entity and retirement planning. Two offer options.", inquiryDaysAgo: 7 }, template: "tpl-strategy", stage: "screening", fee: 32000, effortHours: 16, offerGroup: "castillo", intake: IA({ returnTypes: ["1065", "1040"], incomeRange: "over-1m", incomeSources: ["Self-employment or business income", "Investment income"], employees: 15, assets: ["Commercial real estate", "Taxable brokerage accounts"], upcomingEvents: ["Retirement or career change"], currentStrategy: "401(k) only", advisorContact: "yearly", goal: "Entity structure and retirement planning" }) },
  { id: "eng-p-castillo-lite", name: "Strategy review (light)", client: { id: "cl-castillo", name: "Castillo Medical Group", kind: "business", referral: "Attorney referral", notes: "", inquiryDaysAgo: 7 }, template: "tpl-strategy", stage: "screening", fee: 12000, effortHours: 9, offerGroup: "castillo" },
  { id: "eng-p-wu", client: { id: "cl-wu", name: "Grace Wu", kind: "individual", referral: "Website", notes: "Freelance designer, quarterly estimates.", inquiryDaysAgo: 6 }, template: "tpl-quarterly", stage: "prospect", fee: 1200, intake: IA({ incomeRange: "100k-250k", incomeSources: ["Self-employment or business income"], hasAdvisor: false, advisorContact: "never", goal: "Get quarterly estimates right" }) },
  { id: "eng-p-north", client: { id: "cl-north", name: "Northgate Holdings", kind: "business", referral: "Cold inquiry", notes: "Wants aggressive positions the firm may not support.", inquiryDaysAgo: 5 }, template: "tpl-strategy", stage: "screening", fee: 30000, eligibility: "needs-review", eligibilityNote: "", intake: IA({ returnTypes: ["1120", "1040"], incomeRange: "over-1m", incomeSources: ["Self-employment or business income", "Investment income"], assets: ["Private investments", "Cryptocurrency"], currentStrategy: "Wants aggressive positions", advisorContact: "ongoing", goal: "Pay as little tax as possible" }), review: { recommendation: "decline", summary: "Has switched CPAs several times and did not act on earlier recommendations. Wants positions we would not take.", byId: "emp-priya", checks: { changedAdvisorsOften: true, ignoredPastAdvice: true } } },
  { id: "eng-p-delgado", client: { id: "cl-delgado", name: "Delgado Family Trust", kind: "individual", referral: "Client referral", notes: "Trust and individual returns.", inquiryDaysAgo: 4 }, template: "tpl-mixed", stage: "prospect", fee: 8500, intake: IA({ returnTypes: ["1040"], incomeRange: "250k-500k", incomeSources: ["Investment income", "Retirement distributions"], upcomingEvents: ["Large gift or inheritance"], goal: "Trust and estate questions" }) },
  { id: "eng-p-harbor", client: { id: "cl-harbor", name: "Harbor Yoga Studio", kind: "business", referral: "Website", notes: "First-year S corporation.", inquiryDaysAgo: 3 }, template: "tpl-business", stage: "prospect", fee: 4200, intake: IA({ returnTypes: ["1120S"], incomeRange: "100k-250k", incomeSources: ["Self-employment or business income"], employees: 3, goal: "First-year S corporation filing" }) },
  { id: "eng-p-iyer", client: { id: "cl-iyer", name: "Ravi Iyer", kind: "individual", referral: "Client referral", notes: "Equity compensation, wants planning.", inquiryDaysAgo: 2 }, template: "tpl-strategy", stage: "prospect", fee: 19000, intake: IA({ incomeRange: "500k-1m", incomeSources: ["W-2 wages", "Stock compensation"], assets: ["Taxable brokerage accounts"], upcomingEvents: ["Stock option exercise or major equity event"], currentStrategy: "None yet", goal: "Plan the option exercise" }) },
  { id: "eng-p-vega", client: { id: "cl-vega", name: "Vega household", kind: "individual", referral: "Client referral", notes: "", inquiryDaysAgo: 2 }, template: "tpl-mixed", stage: "prospect", fee: 6200, intake: IA({ incomeRange: "250k-500k", upcomingEvents: ["Marriage, divorce, or growing family"], recentTransactions: true, goal: "New baby and a home purchase" }) },
  { id: "eng-p-boone", client: { id: "cl-boone", name: "Boone Hardware", kind: "business", referral: "Website", notes: "Fee not discussed yet.", inquiryDaysAgo: 1 }, template: "tpl-business", stage: "prospect", fee: null, intake: IA({ returnTypes: ["1120S"], incomeRange: null, incomeSources: ["Self-employment or business income"], employees: 8, goal: "Not answered yet" }) },
];

export function seedAssumptions(at: string): Assumption[] {
  // Public demo: fictional values only. Figures from the owner interview stay in private notes
  // and are entered by the owner, never shipped in this repository.
  return [
    { key: "fees", label: "Fees, effort, chances and costs", value: 0, unit: "n/a", source: "synthetic", notes: "Every client, fee, effort estimate and probability in the demo is fictional.", updatedAt: at },
    { key: "overheadPerHour", label: "Overhead per labor hour (pricing, risk)", value: A.overheadPerHour.value, unit: "$ per hour", source: "synthetic", notes: "Placeholder. Replace with your overhead pool divided by productive hours.", updatedAt: at },
    { key: "reserveShare", label: "Share of client-work time held in reserve", value: 0.15, unit: "share", source: "synthetic", notes: "Editable on the Plan page. The Risk view suggests a level from your demand assumptions.", updatedAt: at },
    { key: "productiveShare", label: "Share of paid time on client work", value: 0.85, unit: "share", source: "synthetic", notes: "Set per person in Team settings. The owner's share is lower because of firm management.", updatedAt: at },
    { key: "advisoryPremium", label: "Advisory earns more per hour than compliance", value: 0, unit: "owner to confirm", source: "owner", notes: "Context only. Never applied as a multiplier to fees; each engagement has its own fee.", updatedAt: at },
  ];
}

export function seedWorkspace(todayInput: ISODate): Workspace {
  const today = nextWorkday(todayInput);
  const at = `${today}T09:00:00`;
  const templates = seedTemplates();
  const employees = seedEmployees();
  const clients: Client[] = [];
  const engagements: Engagement[] = [];
  let tasks: Task[] = [];

  for (const s of SEED) {
    if (!clients.find((c) => c.id === s.client.id)) {
      clients.push({
        id: s.client.id,
        name: s.client.name,
        kind: s.client.kind,
        referral: s.client.referral,
        notes: s.client.notes,
        status: s.stage === "active" ? "active" : "prospect",
        inquiryDate: addDays(today, -s.client.inquiryDaysAgo),
      });
    }
    const tpl = templates.find((t) => t.id === s.template)!;
    const startDate = s.startedDaysAgo !== undefined ? addWorkdays(today, -s.startedDaysAgo) : null;
    const e: Engagement = {
      id: s.id,
      clientId: s.client.id,
      name: s.name ?? tpl.name,
      templateId: tpl.id,
      templateVersion: tpl.version,
      serviceType: tpl.serviceType,
      stage: s.stage,
      fee: s.fee,
      feeSource: "synthetic",
      directCost: tpl.defaultDirectCost,
      probability: s.probability ?? null,
      effortOverrideMinutes: s.effortHours ? s.effortHours * 60 : null,
      dueDate: s.dueInDays !== undefined ? addWorkdays(today, s.dueInDays) : null,
      eligibility: s.eligibility ?? "eligible",
      eligibilityNote: s.eligibilityNote ?? "",
      decision: "auto",
      offerGroup: s.offerGroup ?? null,
      leadId: s.lead ?? null,
      startDate,
      createdAt: `${addDays(today, -s.client.inquiryDaysAgo)}T10:00:00`,
      completedAt: null,
      intake: s.intake ?? null,
      intakeReview: s.review
        ? { checks: { changedAdvisorsOften: false, ignoredPastAdvice: false }, ...s.review, at: `${addWorkdays(today, -1)}T15:30:00`, status: "submitted", ownerNote: null, decidedAt: null }
        : s.intake && s.client.inquiryDaysAgo >= 4
          ? { recommendation: "take-on", summary: `Good fit for a ${tpl.name.toLowerCase()}.`, byId: "emp-priya", at: `${addWorkdays(today, -3)}T11:00:00`, status: "approved", checks: { changedAdvisorsOften: false, ignoredPastAdvice: false }, ownerNote: null, decidedAt: `${addWorkdays(today, -2)}T09:30:00` }
          : null,
    };
    engagements.push(e);
    const ts = instantiateTasks(e, tpl, startDate ?? today);
    for (const t of ts) {
      if (s.stepDue?.[t.key] !== undefined) t.dueDate = workdaysFrom(today, s.stepDue[t.key] + 1)[s.stepDue[t.key]];
      const mark = (state: TaskState, daysAgo: number, by: string) =>
        t.history.push({ at: `${addWorkdays(today, -daysAgo)}T${String(9 + (t.history.length % 7)).padStart(2, "0")}:15:00`, state, by });
      const started = s.startedDaysAgo ?? 0;
      if (s.done?.includes(t.key)) {
        t.state = "done";
        t.actualMinutes = Math.round(t.estimateMinutes * (0.9 + ((t.key.length * 7) % 5) / 10));
        if (t.actor === "client" && t.request) {
          t.request.submission = { at: `${addWorkdays(today, -Math.max(1, started - 4))}T14:00:00`, fileName: "documents.pdf (sample)" };
          mark("waiting-client", started, "System");
          mark("in-review", Math.max(1, started - 4), "Client");
        } else mark("in-progress", Math.max(1, started - 1), "Staff");
        mark("done", Math.max(1, started - 5), t.actor === "client" ? "Reviewer" : "Staff");
        t.assigneeId = t.actor === "staff" ? (s.lead ?? null) : null;
      } else if (s.inProgress?.includes(t.key)) {
        t.state = "in-progress";
        t.assigneeId = s.lead ?? null;
        t.actualMinutes = Math.round(t.estimateMinutes * 0.4);
        mark("in-progress", 2, "Staff");
      } else if (s.submitted?.includes(t.key) && t.request) {
        t.state = "in-review";
        t.request.submission = { at: `${addWorkdays(today, -1)}T16:20:00`, fileName: "2025_financials.pdf (sample)" };
        mark("waiting-client", 5, "System");
        mark("in-review", 1, "Client");
      }
    }
    tasks = tasks.concat(ts);
  }

  // Partially assign ready work so the schedule shows reassignments and unassigned items honestly.
  const ws: Workspace = {
    schemaVersion: SCHEMA_VERSION,
    firmName: "DROverview",
    today,
    skills: SKILLS,
    employees,
    templates,
    clients,
    engagements,
    tasks,
    notifications: [],
    audit: [{ id: "a-seed", at, actor: "System", action: "Demo created", detail: "Fictional demonstration data loaded." }],
    assumptions: seedAssumptions(at),
    plan: { horizonMonths: 12, reserveShare: 0.15, capacityMode: "qualified", chargeLabor: false, baseline: "first-come" },
    reminders: { firstAfterDays: 3, everyDays: 4, maxReminders: 3, quietWeekends: true },
    screening: { enabled: true },
    scenarios: [],
    activeScenarioId: "live",
    liveRun: null,
    lastSchedule: null,
  };
  // Add one historical completed engagement set for Performance (observed demo history).
  addHistory(ws);
  const out = recomputeStates(ws);
  // Backdate open client requests so waiting time is realistic, and assign some ready work to leads.
  const started = new Map(SEED.filter((x) => x.startedDaysAgo !== undefined).map((x) => [x.id, x.startedDaysAgo!]));
  out.tasks = out.tasks.map((orig) => {
    let t = orig;
    const e = out.engagements.find((x) => x.id === t.engagementId)!;
    if (e.stage !== "active" || ["done", "canceled"].includes(t.state)) return t;
    const ago = started.get(e.id) ?? 0;
    // Re-date open work from today so the demo starts with realistic, mostly achievable deadlines.
    const open = out.tasks.filter((x) => x.engagementId === e.id && !["done", "canceled"].includes(x.state));
    const k = open.findIndex((x) => x.id === t.id);
    const spacing = e.serviceType === "advisory" ? 3 : 2;
    void k;
    void spacing;
    if (t.state === "waiting-client") {
      const opened = Math.max(1, Math.round(ago / 2));
      t = { ...t, history: t.history.map((h, i) => (i === t.history.length - 1 ? { ...h, at: `${addWorkdays(today, -opened)}T09:00:00` } : h)) };
    }
    if (t.state === "ready" && !t.assigneeId) {
      const lead = employees.find((x) => x.id === e.leadId);
      const leaveUnassigned = e.id === "eng-okafor" || e.id === "eng-tanaka";
      if (lead && t.skill && lead.skills.includes(t.skill) && !leaveUnassigned) t = { ...t, assigneeId: lead.id };
    }
    return t;
  });
  // Simulated messages the clients would already have received for open requests.
  for (const t of out.tasks) {
    if (t.actor !== "client" || (t.state !== "waiting-client" && t.state !== "in-review")) continue;
    const e = out.engagements.find((x) => x.id === t.engagementId)!;
    const opened = t.history.find((h) => h.state === "waiting-client")?.at ?? `${today}T09:00:00`;
    out.notifications.push({ id: `n-seed-${t.id}`, at: opened, to: { kind: "client", id: e.clientId }, channel: "email-simulated", text: `New request: ${t.name}.`, key: `open:${t.id}:seed`, read: true });
  }
  out.notifications.sort((a, b) => (a.at < b.at ? 1 : -1));
  out.engagements = out.engagements.map((e) => {
    if (e.stage !== "active") return e;
    // One target date per engagement, leaving room for its remaining steps.
    const open = out.tasks.filter((t) => t.engagementId === e.id && !["done", "canceled"].includes(t.state));
    const spacing = e.serviceType === "advisory" ? 3 : 2;
    return { ...e, dueDate: addWorkdays(today, 3 + spacing * open.length + (e.id.length % 3)) };
  });
  return out;
}

/** Completed fictional engagements with estimate vs actual effort and waiting time, for the Performance view. */
function addHistory(ws: Workspace) {
  const tplInd = ws.templates.find((t) => t.id === "tpl-individual")!;
  const tplBiz = ws.templates.find((t) => t.id === "tpl-business")!;
  const tplStr = ws.templates.find((t) => t.id === "tpl-strategy")!;
  const rows: { tpl: EngagementTemplate; name: string; fee: number; startAgo: number; factor: number; clientWait: number; lead: string }[] = [
    { tpl: tplInd, name: "Archer household", fee: 1700, startAgo: 70, factor: 1.15, clientWait: 9, lead: "emp-marcus" },
    { tpl: tplInd, name: "Bello family", fee: 1800, startAgo: 66, factor: 0.95, clientWait: 3, lead: "emp-priya" },
    { tpl: tplInd, name: "Chen and Ortiz", fee: 1900, startAgo: 60, factor: 1.3, clientWait: 12, lead: "emp-marcus" },
    { tpl: tplInd, name: "Dawson household", fee: 1700, startAgo: 55, factor: 1.05, clientWait: 5, lead: "emp-priya" },
    { tpl: tplBiz, name: "Elm Street Cafe LLC", fee: 4800, startAgo: 64, factor: 1.25, clientWait: 10, lead: "emp-priya" },
    { tpl: tplBiz, name: "Foster Plumbing Inc.", fee: 5200, startAgo: 52, factor: 1.1, clientWait: 6, lead: "emp-priya" },
    { tpl: tplBiz, name: "Gable Studio LLC", fee: 4600, startAgo: 47, factor: 0.9, clientWait: 4, lead: "emp-marcus" },
    { tpl: tplStr, name: "Hart Ventures", fee: 19000, startAgo: 75, factor: 1.2, clientWait: 8, lead: "emp-avery" },
    { tpl: tplStr, name: "Ibarra Orthodontics", fee: 21000, startAgo: 58, factor: 1.35, clientWait: 11, lead: "emp-avery" },
    { tpl: tplStr, name: "Jensen Family Office", fee: 17500, startAgo: 44, factor: 1.05, clientWait: 5, lead: "emp-avery" },
  ];
  rows.forEach((r, i) => {
    const cid = `cl-hist-${i}`;
    ws.clients.push({ id: cid, name: r.name, kind: r.tpl.id === "tpl-individual" ? "individual" : "business", status: "archived", inquiryDate: addDays(ws.today, -r.startAgo - 10), referral: "Existing client", notes: "" });
    const start = addDays(ws.today, -r.startAgo);
    const e: Engagement = {
      id: `eng-hist-${i}`,
      clientId: cid,
      name: r.tpl.name,
      templateId: r.tpl.id,
      templateVersion: r.tpl.version,
      serviceType: r.tpl.serviceType,
      stage: "completed",
      fee: r.fee,
      feeSource: "synthetic",
      directCost: r.tpl.defaultDirectCost,
      probability: null,
      effortOverrideMinutes: null,
      dueDate: addDays(start, 28),
      eligibility: "eligible",
      eligibilityNote: "",
      decision: "auto",
      offerGroup: null,
      leadId: r.lead,
      startDate: start,
      createdAt: `${start}T10:00:00`,
      completedAt: null,
      intake: null,
      intakeReview: null,
    };
    const ts = instantiateTasks(e, r.tpl, start);
    let day = start;
    for (const t of ts) {
      const begin = day;
      if (t.actor === "client") {
        const end = addDays(begin, r.clientWait);
        t.history = [
          { at: `${begin}T09:00:00`, state: "waiting-client", by: "System" },
          { at: `${end}T15:00:00`, state: "in-review", by: "Client" },
          { at: `${addDays(end, 1)}T11:00:00`, state: "done", by: "Reviewer" },
        ];
        t.request!.submission = { at: `${end}T15:00:00`, fileName: "documents.pdf (sample)" };
        day = addDays(end, 1);
      } else {
        const wait = t.skill === "signoff" ? 2 : 1; // internal queue time
        const workStart = addDays(begin, wait);
        const f = r.factor * (1 + (((t.key.length + i) % 3) - 1) * 0.05);
        t.actualMinutes = Math.round(t.estimateMinutes * f);
        const workDays = Math.max(1, Math.ceil(t.actualMinutes / 300));
        t.history = [
          { at: `${begin}T09:00:00`, state: "ready", by: "System" },
          { at: `${workStart}T09:30:00`, state: "in-progress", by: "Staff" },
          { at: `${addDays(workStart, workDays - 1)}T16:00:00`, state: "done", by: "Staff" },
        ];
        t.assigneeId = t.skill === "signoff" || t.skill === "advisory" ? "emp-avery" : r.lead === "emp-avery" ? "emp-priya" : r.lead;
        day = addDays(workStart, workDays - 1);
      }
      t.state = "done";
    }
    e.completedAt = `${day}T17:00:00`;
    ws.engagements.push(e);
    ws.tasks.push(...ts);
  });
}
