import type { EngagementStage, ServiceType, SourceCategory, TaskState } from "./types";

export const STAGE_LABEL: Record<EngagementStage, string> = {
  prospect: "New inquiry",
  screening: "Screening",
  proposal: "Proposal sent",
  active: "Active",
  completed: "Completed",
  deferred: "Deferred",
  referred: "Referred out",
  declined: "Client declined",
  canceled: "Canceled",
};

export const SERVICE_LABEL: Record<ServiceType, string> = {
  compliance: "Compliance",
  advisory: "Advisory",
  mixed: "Mixed",
  custom: "Custom",
};

export const TASK_STATE_LABEL: Record<TaskState, string> = {
  "not-ready": "Not ready",
  "waiting-client": "Waiting on client",
  ready: "Ready",
  "in-progress": "In progress",
  "in-review": "Needs review",
  done: "Done",
  blocked: "Blocked",
  canceled: "Canceled",
};

export const SOURCE_LABEL: Record<SourceCategory, string> = {
  interview: "Interview estimate",
  owner: "Entered by owner",
  synthetic: "Fictional demo value",
  observed: "Observed",
  derived: "Derived",
};

export function stateClass(s: TaskState, ownerAccountable = false): string {
  switch (s) {
    case "waiting-client":
      return "s-client";
    case "in-review":
      return ownerAccountable ? "s-owner" : "s-staff";
    case "ready":
      return "s-ready";
    case "in-progress":
      return ownerAccountable ? "s-owner" : "s-staff";
    case "done":
      return "s-done";
    case "blocked":
      return "s-risk";
    default:
      return "s-muted";
  }
}
