/**
 * "Work you do": one picker for every kind of work, shared by the website and the phone app.
 *
 * ## The idea (contract 1.138.0)
 *
 * A Partner picks the same photo tiles a customer taps. A tile is a **group** ("Construction
 * labour", "Fan & light"), and picking it turns on every job in it; "Choose jobs" unticks the few
 * they do not do. Each tile says how the work comes in: fixed price, team work paid per day, or a
 * visit and then a quote.
 *
 * Fixed-price jobs are stored on the application as before (`service_variant_ids`). Team and
 * project work is stored as `work_requests`, which Operations approves one service at a time, in
 * the same review as the application. Their details (team size, biggest job, any extra question)
 * are asked **once per group** and copied to every service in it.
 *
 * Platform-neutral on purpose (no React, no browser or native APIs): both apps import these
 * functions so they cannot disagree.
 */

import type { Schemas } from "@vsolve/api-client";

import {
  findSkillForCategory,
  groupByService,
  type CategoryRef,
  type OfferableService,
  type ServiceGroup,
  type WorkKind,
  type WorkQuestion,
} from "./partner-work";

type PartnerSkill = Schemas["PartnerSkillOption"];
type WorkRequestRow = Schemas["PartnerWorkRequest"];

/** The order kinds are listed in, everywhere. */
export const WORK_KINDS: readonly WorkKind[] = ["FIXED_PRICE", "TEAM_WORK", "VISIT_AND_QUOTE"];

/** Kinds that need Operations to approve each service, with details asked once per group. */
export function isRequestedWork(kind: WorkKind): boolean {
  return kind === "TEAM_WORK" || kind === "VISIT_AND_QUOTE";
}

/* -------------------------------------------------------------------------
   Groups: the photo tiles
   ------------------------------------------------------------------------- */

export interface WorkServiceGroup extends ServiceGroup {
  workKind: WorkKind;
}

export interface WorkGroup {
  /** Stable across screens: the category and group names. */
  key: string;
  name: string;
  categoryName: string;
  imageUrl: string;
  iconKey: string;
  displayOrder: number;
  /** Every kind of work in the group, in `WORK_KINDS` order. */
  kinds: WorkKind[];
  services: WorkServiceGroup[];
  variantIds: string[];
}

export function workGroupKey(categoryName: string, groupName: string): string {
  return `${categoryName}::${groupName}`;
}

/**
 * The groups of the given rows, in display order. `kinds` narrows to services of those kinds
 * ("Add work" after approval offers team and project work only).
 */
export function workGroups(
  services: readonly OfferableService[],
  options: { categoryName?: string; kinds?: readonly WorkKind[] } = {},
): WorkGroup[] {
  const rows = services.filter(
    (row) =>
      (options.categoryName === undefined || row.categoryName === options.categoryName) &&
      (options.kinds === undefined || options.kinds.includes(row.workKind)),
  );
  const groups = new Map<string, WorkGroup>();
  for (const row of rows) {
    const key = workGroupKey(row.categoryName, row.groupName);
    let group = groups.get(key);
    if (group === undefined) {
      group = {
        key,
        name: row.groupName,
        categoryName: row.categoryName,
        imageUrl: row.groupImageUrl,
        iconKey: row.groupIconKey,
        displayOrder: row.groupDisplayOrder,
        kinds: [],
        services: [],
        variantIds: [],
      };
      groups.set(key, group);
    }
    group.variantIds.push(row.variantId);
    if (!group.kinds.includes(row.workKind)) group.kinds.push(row.workKind);
  }
  for (const group of groups.values()) {
    group.kinds.sort((a, b) => WORK_KINDS.indexOf(a) - WORK_KINDS.indexOf(b));
    const groupRows = rows.filter((row) => group.variantIds.includes(row.variantId));
    group.services = groupByService(groupRows).map((service) => ({
      ...service,
      workKind:
        groupRows.find((row) => row.variantId === service.variantIds[0])?.workKind ?? "FIXED_PRICE",
    }));
  }
  return [...groups.values()].sort(
    (a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name, "en-IN"),
  );
}

/** Categories ("fields") that have anything to pick, in the catalogue's order. */
export function fieldsWithWork<Category extends { name: string }>(
  categories: readonly Category[],
  services: readonly OfferableService[],
  kinds?: readonly WorkKind[],
): Category[] {
  return categories.filter((category) =>
    services.some(
      (row) =>
        row.categoryName === category.name && (kinds === undefined || kinds.includes(row.workKind)),
    ),
  );
}

/** Groups whose name, field or any job matches what was typed. Empty text matches nothing. */
export function searchWorkGroups(groups: readonly WorkGroup[], text: string): WorkGroup[] {
  const term = text.trim().toLocaleLowerCase("en-IN");
  if (term === "") return [];
  return groups.filter(
    (group) =>
      group.name.toLocaleLowerCase("en-IN").includes(term) ||
      group.categoryName.toLocaleLowerCase("en-IN").includes(term) ||
      group.services.some((service) =>
        service.serviceName.toLocaleLowerCase("en-IN").includes(term),
      ),
  );
}

/* -------------------------------------------------------------------------
   Picking
   ------------------------------------------------------------------------- */

export function isGroupPicked(group: Pick<WorkGroup, "variantIds">, picked: readonly string[]): boolean {
  return group.variantIds.some((id) => picked.includes(id));
}

/** How many jobs (services) of the group are picked. */
export function pickedJobCount(group: Pick<WorkGroup, "services">, picked: readonly string[]): number {
  return group.services.filter((service) => service.variantIds.some((id) => picked.includes(id)))
    .length;
}

/** Tapping a tile: on takes every job in it, off drops them all. */
export function toggleGroup(group: Pick<WorkGroup, "variantIds">, picked: readonly string[]): string[] {
  if (isGroupPicked(group, picked)) return picked.filter((id) => !group.variantIds.includes(id));
  return Array.from(new Set([...picked, ...group.variantIds]));
}

/** Picked counts for a summary line: groups and jobs. */
export function pickSummary(
  groups: readonly WorkGroup[],
  picked: readonly string[],
): { groups: number; jobs: number } {
  const pickedGroups = groups.filter((group) => isGroupPicked(group, picked));
  return {
    groups: pickedGroups.length,
    jobs: pickedGroups.reduce((total, group) => total + pickedJobCount(group, picked), 0),
  };
}

/** Fields with at least one pick, keyed by category name, with the number of groups picked. */
export function pickedGroupsByField(
  groups: readonly WorkGroup[],
  picked: readonly string[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const group of groups) {
    if (isGroupPicked(group, picked)) {
      counts.set(group.categoryName, (counts.get(group.categoryName) ?? 0) + 1);
    }
  }
  return counts;
}

/* -------------------------------------------------------------------------
   Turning picks into the application
   ------------------------------------------------------------------------- */

/** One team or project service on the draft, with its details (null until the details step). */
export interface WorkRequestDraft {
  variantId: string;
  maxCrewSize: number | null;
  maxProjectValuePaise: number | null;
  answers: Readonly<Record<string, string | number | boolean>>;
}

/** Statuses that are still the Partner's pick: not withdrawn, refused or paused. */
const LIVE_STATUSES = new Set(["REQUESTED", "UNDER_REVIEW", "CHANGES_REQUIRED", "APPROVED"]);

/** The server's rows as draft picks. Refused, paused and withdrawn rows are not picks. */
export function workRequestDrafts(rows: readonly WorkRequestRow[] | undefined): WorkRequestDraft[] {
  return (rows ?? [])
    .filter((row) => LIVE_STATUSES.has(row.status))
    .map((row) => ({
      variantId: row.variant_id,
      maxCrewSize: row.max_crew_size,
      maxProjectValuePaise: row.max_project_value_paise,
      answers: answersOf(row.registration_answers),
    }));
}

function answersOf(raw: Record<string, unknown>): Record<string, string | number | boolean> {
  const answers: Record<string, string | number | boolean> = {};
  for (const [code, value] of Object.entries(raw)) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      answers[code] = value;
    }
  }
  return answers;
}

/** Every picked variant: fixed-price services plus team and project requests. */
export function allPickedIds(
  fixedVariantIds: readonly string[],
  workRequests: readonly WorkRequestDraft[],
): string[] {
  return Array.from(new Set([...fixedVariantIds, ...workRequests.map((row) => row.variantId)]));
}

/**
 * What the draft should hold after a pick changed.
 *
 * Fixed-price ids go to `serviceVariantIds`. Team and project ids become work requests, keeping
 * the details already entered for ones still picked. Skills follow the fixed-price picks: the
 * field's own trade (as ticking a category did) and any trade a picked job needs.
 */
export function applyPicks({
  picked,
  services,
  previous,
  categories,
  skills,
}: {
  picked: readonly string[];
  services: readonly OfferableService[];
  previous: readonly WorkRequestDraft[];
  categories: readonly CategoryRef[];
  skills: readonly PartnerSkill[];
}): { serviceVariantIds: string[]; workRequests: WorkRequestDraft[]; skillCodes: string[] } {
  const byId = new Map(services.map((row) => [row.variantId, row]));
  const fixed = picked.filter((id) => byId.get(id)?.workKind === "FIXED_PRICE");
  const requested = picked.filter((id) => {
    const kind = byId.get(id)?.workKind;
    return kind !== undefined && isRequestedWork(kind);
  });
  const kept = new Map(previous.map((row) => [row.variantId, row]));
  const workRequests = requested.map(
    (variantId) =>
      kept.get(variantId) ?? { variantId, maxCrewSize: null, maxProjectValuePaise: null, answers: {} },
  );

  const offered = new Set(skills.map((skill) => skill.code));
  const codes = new Set<string>();
  for (const id of fixed) {
    const row = byId.get(id);
    if (row === undefined) continue;
    if (row.requiredSkillCode !== "" && offered.has(row.requiredSkillCode)) {
      codes.add(row.requiredSkillCode);
    }
    const category = categories.find((candidate) => candidate.name === row.categoryName);
    const own = category ? findSkillForCategory(skills, category) : undefined;
    if (own !== undefined) codes.add(own.code);
  }
  return { serviceVariantIds: fixed, workRequests, skillCodes: [...codes].sort() };
}

/** Picked fixed-price jobs whose trade the server does not offer yet: they cannot be sent. */
export function groupsNotOpenYet(
  groups: readonly WorkGroup[],
  picked: readonly string[],
  skills: readonly PartnerSkill[],
  services: readonly OfferableService[],
): Set<string> {
  const offered = new Set(skills.map((skill) => skill.code));
  const byId = new Map(services.map((row) => [row.variantId, row]));
  const blocked = new Set<string>();
  for (const group of groups) {
    const closed = group.variantIds.some((id) => {
      const row = byId.get(id);
      return (
        picked.includes(id) &&
        row !== undefined &&
        row.workKind === "FIXED_PRICE" &&
        row.requiredSkillCode !== "" &&
        !offered.has(row.requiredSkillCode)
      );
    });
    if (closed) blocked.add(group.key);
  }
  return blocked;
}

/* -------------------------------------------------------------------------
   Details, once per group
   ------------------------------------------------------------------------- */

export type WorkAsk = "max_crew_size" | "max_project_value_paise";

function readAsk(name: string): WorkAsk | null {
  return name === "max_crew_size" || name === "max_project_value_paise" ? name : null;
}

/** One card on the details step: a group's team or project services, asked about together. */
export interface WorkDetailGroup {
  key: string;
  name: string;
  categoryName: string;
  kind: WorkKind;
  variantIds: string[];
  serviceNames: string[];
  asks: WorkAsk[];
  questions: WorkQuestion[];
  requiresInsurance: boolean;
}

/** The details cards for the picked team and project services, one per group and kind. */
export function workDetailGroups(
  workRequests: readonly WorkRequestDraft[],
  services: readonly OfferableService[],
): WorkDetailGroup[] {
  const byId = new Map(services.map((row) => [row.variantId, row]));
  const cards = new Map<string, WorkDetailGroup & { order: number }>();
  for (const request of workRequests) {
    const row = byId.get(request.variantId);
    if (row === undefined) continue;
    const key = `${workGroupKey(row.categoryName, row.groupName)}::${row.workKind}`;
    let card = cards.get(key);
    if (card === undefined) {
      card = {
        key,
        name: row.groupName,
        categoryName: row.categoryName,
        kind: row.workKind,
        variantIds: [],
        serviceNames: [],
        asks: [],
        questions: [],
        requiresInsurance: false,
        order: row.groupDisplayOrder,
      };
      cards.set(key, card);
    }
    card.variantIds.push(row.variantId);
    if (!card.serviceNames.includes(row.serviceName)) card.serviceNames.push(row.serviceName);
    for (const name of row.asks) {
      const ask = readAsk(name);
      if (ask !== null && !card.asks.includes(ask)) card.asks.push(ask);
    }
    for (const question of row.questions) {
      if (!card.questions.some((held) => held.code === question.code)) card.questions.push(question);
    }
    card.requiresInsurance = card.requiresInsurance || row.requiresInsurance;
  }
  return [...cards.values()]
    .sort(
      (a, b) =>
        a.categoryName.localeCompare(b.categoryName, "en-IN") ||
        a.order - b.order ||
        a.name.localeCompare(b.name, "en-IN"),
    )
    .map(({ order: _order, ...card }) => card);
}

export interface WorkDetailValues {
  maxCrewSize: number | null;
  maxProjectValuePaise: number | null;
  answers: Readonly<Record<string, string | number | boolean>>;
}

/** What a card shows: the first value entered for any service in it. */
export function detailValuesFor(
  card: WorkDetailGroup,
  workRequests: readonly WorkRequestDraft[],
): WorkDetailValues {
  const rows = workRequests.filter((row) => card.variantIds.includes(row.variantId));
  const answers: Record<string, string | number | boolean> = {};
  for (const question of card.questions) {
    const value = rows.find((row) => row.answers[question.code] !== undefined)?.answers[
      question.code
    ];
    if (value !== undefined) answers[question.code] = value;
  }
  return {
    maxCrewSize: rows.find((row) => row.maxCrewSize !== null)?.maxCrewSize ?? null,
    maxProjectValuePaise:
      rows.find((row) => row.maxProjectValuePaise !== null)?.maxProjectValuePaise ?? null,
    answers,
  };
}

/** Copies a card's values to every service in it, each taking only what it asks. */
export function applyDetailValues(
  workRequests: readonly WorkRequestDraft[],
  card: WorkDetailGroup,
  values: WorkDetailValues,
  services: readonly OfferableService[],
): WorkRequestDraft[] {
  const byId = new Map(services.map((row) => [row.variantId, row]));
  return workRequests.map((request) => {
    if (!card.variantIds.includes(request.variantId)) return request;
    const row = byId.get(request.variantId);
    const asks = new Set(row?.asks ?? []);
    const codes = new Set((row?.questions ?? []).map((question) => question.code));
    const answers: Record<string, string | number | boolean> = {};
    for (const [code, value] of Object.entries(values.answers)) {
      if (codes.has(code)) answers[code] = value;
    }
    return {
      variantId: request.variantId,
      maxCrewSize: asks.has("max_crew_size") ? values.maxCrewSize : null,
      maxProjectValuePaise: asks.has("max_project_value_paise") ? values.maxProjectValuePaise : null,
      answers,
    };
  });
}

/** Whether a card has everything the server will check when it is sent. */
export function isDetailComplete(card: WorkDetailGroup, values: WorkDetailValues): boolean {
  const asksDone = card.asks.every((ask) => {
    const value = ask === "max_crew_size" ? values.maxCrewSize : values.maxProjectValuePaise;
    return value !== null && value > 0;
  });
  const questionsDone = card.questions.every(
    (question) => !question.required || values.answers[question.code] !== undefined,
  );
  return asksDone && questionsDone;
}

export function allDetailsComplete(
  workRequests: readonly WorkRequestDraft[],
  services: readonly OfferableService[],
): boolean {
  return workDetailGroups(workRequests, services).every((card) =>
    isDetailComplete(card, detailValuesFor(card, workRequests)),
  );
}

/** The wire shape for `work_requests` and `POST /partner/work-requests/`. */
export function workRequestPayload(
  workRequests: readonly WorkRequestDraft[],
): Schemas["PartnerWorkRequestInputRequest"][] {
  return workRequests.map((row) => ({
    variant_id: row.variantId,
    max_crew_size: row.maxCrewSize,
    max_project_value_paise: row.maxProjectValuePaise,
    registration_answers: { ...row.answers },
  }));
}

/** Whether two draft lists hold the same picks and the same details. */
export function sameWorkRequests(
  left: readonly WorkRequestDraft[],
  right: readonly WorkRequestDraft[],
): boolean {
  if (left.length !== right.length) return false;
  const key = (row: WorkRequestDraft) =>
    JSON.stringify([
      row.variantId,
      row.maxCrewSize,
      row.maxProjectValuePaise,
      Object.entries(row.answers).sort(([a], [b]) => a.localeCompare(b)),
    ]);
  const sorted = (rows: readonly WorkRequestDraft[]) => rows.map(key).sort().join("\u0000");
  return sorted(left) === sorted(right);
}

/* -------------------------------------------------------------------------
   My work: where each group stands
   ------------------------------------------------------------------------- */

/** One word a Partner reads per group, most urgent first when a group's jobs disagree. */
export type WorkGroupStatus = "NEEDS_FIX" | "CHECKING" | "LIVE" | "PAUSED" | "NOT_APPROVED";

const STATUS_ORDER: readonly WorkGroupStatus[] = [
  "NEEDS_FIX",
  "CHECKING",
  "LIVE",
  "PAUSED",
  "NOT_APPROVED",
];

function statusOfRequest(status: string): WorkGroupStatus {
  switch (status) {
    case "APPROVED":
      return "LIVE";
    case "CHANGES_REQUIRED":
      return "NEEDS_FIX";
    case "SUSPENDED":
      return "PAUSED";
    case "REJECTED":
      return "NOT_APPROVED";
    default:
      return "CHECKING";
  }
}

export interface MyWorkGroup {
  key: string;
  name: string;
  categoryName: string;
  kinds: WorkKind[];
  status: WorkGroupStatus;
  liveJobs: number;
  totalJobs: number;
  /** Operations' note for a fix, a refusal or a pause. Empty otherwise. */
  note: string;
  /** The team and project services in the group, for "Fix" and "Add work". */
  workVariantIds: string[];
}

/**
 * Every group the Partner works in, with one status each.
 *
 * Fixed-price jobs are live once the application is approved and being checked before. Team and
 * project jobs carry their own review status. Rows whose service has left the catalogue still
 * show, under the names the server sent.
 */
export function myWorkGroups({
  services,
  fixedVariantIds,
  applicationApproved,
  workRequests,
}: {
  services: readonly OfferableService[];
  fixedVariantIds: readonly string[];
  applicationApproved: boolean;
  workRequests: readonly WorkRequestRow[];
}): MyWorkGroup[] {
  const byId = new Map(services.map((row) => [row.variantId, row]));
  const groups = new Map<string, MyWorkGroup & { statuses: WorkGroupStatus[]; order: number }>();

  function entry(categoryName: string, groupName: string, order: number) {
    const key = workGroupKey(categoryName, groupName);
    let group = groups.get(key);
    if (group === undefined) {
      group = {
        key,
        name: groupName,
        categoryName,
        kinds: [],
        status: "CHECKING",
        liveJobs: 0,
        totalJobs: 0,
        note: "",
        workVariantIds: [],
        statuses: [],
        order,
      };
      groups.set(key, group);
    }
    return group;
  }

  const fixedServices = new Set<string>();
  for (const id of fixedVariantIds) {
    const row = byId.get(id);
    if (row === undefined || fixedServices.has(row.serviceId)) continue;
    fixedServices.add(row.serviceId);
    const group = entry(row.categoryName, row.groupName, row.groupDisplayOrder);
    if (!group.kinds.includes("FIXED_PRICE")) group.kinds.push("FIXED_PRICE");
    const status: WorkGroupStatus = applicationApproved ? "LIVE" : "CHECKING";
    group.statuses.push(status);
    group.totalJobs += 1;
    if (status === "LIVE") group.liveJobs += 1;
  }

  for (const request of workRequests) {
    const row = byId.get(request.variant_id);
    const group = entry(
      request.category_name,
      request.group_name,
      row?.groupDisplayOrder ?? Number.MAX_SAFE_INTEGER,
    );
    if (!group.kinds.includes(request.work_kind)) group.kinds.push(request.work_kind);
    const status = statusOfRequest(request.status);
    group.statuses.push(status);
    group.totalJobs += 1;
    if (status === "LIVE") group.liveJobs += 1;
    group.workVariantIds.push(request.variant_id);
    if (request.review_notes !== "" && status !== "LIVE" && group.note === "") {
      group.note = request.review_notes;
    }
  }

  return [...groups.values()]
    .map(({ statuses, order, ...group }) => ({
      ...group,
      order,
      kinds: [...group.kinds].sort((a, b) => WORK_KINDS.indexOf(a) - WORK_KINDS.indexOf(b)),
      status: STATUS_ORDER.find((status) => statuses.includes(status)) ?? "CHECKING",
    }))
    .sort(
      (a, b) =>
        STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
        a.categoryName.localeCompare(b.categoryName, "en-IN") ||
        a.order - b.order,
    )
    .map(({ order: _order, ...group }) => group);
}

/** Whether the application holds any team or project work the Partner still means to do. */
export function hasLiveWorkRequests(rows: readonly WorkRequestRow[] | undefined): boolean {
  return (rows ?? []).some((row) => LIVE_STATUSES.has(row.status));
}

/**
 * Whether a team or project pick still with the Partner is missing the one number its kind asks
 * for. Readiness reads it from the application alone; the server also checks any extra question
 * when the application is sent.
 */
export function workRequestsMissingDetails(rows: readonly WorkRequestRow[] | undefined): boolean {
  return (rows ?? []).some(
    (row) =>
      (row.status === "REQUESTED" || row.status === "CHANGES_REQUIRED") &&
      ((row.work_kind === "TEAM_WORK" && row.max_crew_size === null) ||
        (row.work_kind === "VISIT_AND_QUOTE" && row.max_project_value_paise === null)),
  );
}

/** Variants a Partner can no longer pick in "Add work": already asked for, held or paused. */
export function unavailableForAddWork(rows: readonly WorkRequestRow[]): Set<string> {
  return new Set(
    rows
      .filter((row) => row.status !== "REJECTED" && row.status !== "CHANGES_REQUIRED")
      .map((row) => row.variant_id),
  );
}
