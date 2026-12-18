"use client";

import { experienceLabel, scheduleSummary } from "@vsolve/query/partner-preferences";
import { ApiRequestError, type Schemas } from "@vsolve/api-client";
import { useTranslator, Badge, Button, ErrorState, Skeleton, buttonStyles, useT } from "@vsolve/ui";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { WorkKind } from "@vsolve/query/partner-work";
import { workRequestDrafts } from "@vsolve/query/partner-work-picker";

import { recordPartnerApplicationAcceptance } from "@/features/legal/acceptance";
import { PushOptInCard } from "@/features/notifications/view/partner-push-preferences";
import { WorkKindTag } from "@/features/work-picker/view/work-kind-tag";

import { hiringAsOf } from "../model/employer";
import { SIZES } from "../model/employer-form";
import { previousStep } from "../model/progress";
import { isEditable, outstandingRequirements, requiredDocumentKinds } from "../model/readiness";
import { currentDocument, documentLabelKey, documentStatusPresentation } from "../model/status";
import { isListingTrack } from "../model/steps";
import {
  isVersionConflict,
  usePartnerApplication,
  usePartnerAvailability,
  useSubmitApplication,
  useUpdateApplication,
} from "../queries";
import { useApplicationReference } from "../reference-queries";
import { ApplyDock } from "./apply-shell";
import { StepFrame } from "./application-editor";
import { ConsentList, consentKey } from "./consent-step";
import { ApplicationStatusTracker } from "./status-banner";

type Application = Schemas["PartnerApplication"];
type ConsentDocument = Schemas["PartnerConsentDocument"];

/**
 * The last step: check it, accept the agreements, send it.
 *
 * The agreements live here rather than on a step of their own — accepting the terms and sending
 * the application are one decision. Sending saves any newly ticked agreement first, then submits,
 * so the Partner taps once.
 */
export function ReviewStep() {
  const t = useT();
  const query = usePartnerApplication();
  const availability = usePartnerAvailability();
  const reference = useApplicationReference();
  const isMissing = query.error instanceof ApiRequestError && query.error.status === 404;

  if (query.isPending || reference.isPending || availability.isPending) {
    return (
      <div role="status" aria-label={t("apply.review.loading")} className="flex flex-col gap-3">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-40 w-full rounded-card" />
      </div>
    );
  }

  if ((query.isError && !isMissing) || reference.isError) {
    return (
      <ErrorState
        title={t("apply.editor.loadError.title")}
        message={t("apply.editor.loadError.message")}
        actionLabel={t("common.tryAgain")}
        onAction={() => {
          void query.refetch();
          reference.refetch();
        }}
      />
    );
  }

  const application = query.data ?? null;
  if (application === null) {
    return (
      <StepFrame title={t("apply.steps.review")}>
        <p className="text-sm text-text-secondary">{t("apply.review.notStarted.body")}</p>
        <Link href="/apply" className={buttonStyles({ className: "self-start" })}>
          {t("apply.review.notStarted.cta")}
        </Link>
      </StepFrame>
    );
  }

  return (
    <ReviewForm
      application={application}
      availability={availability.data ?? null}
      requiredConsents={reference.requiredConsents}
      areaNames={new Map(reference.serviceAreas.map((area) => [area.id, area.name]))}
    />
  );
}

function ReviewForm({
  application,
  availability,
  requiredConsents,
  areaNames,
}: {
  application: Application;
  availability: Schemas["PartnerSchedule"] | null;
  requiredConsents: readonly ConsentDocument[];
  areaNames: ReadonlyMap<string, string>;
}) {
  const { locale } = useTranslator();
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const update = useUpdateApplication();
  const submit = useSubmitApplication();

  const editable = isEditable(application);
  const listing = isListingTrack(application.track);
  const locked = new Set(
    application.consents
      .filter((consent) => consent.withdrawn_at === null)
      .map((consent) => consentKey(consent.purpose, consent.document_version)),
  );
  const [accepted, setAccepted] = useState<ReadonlySet<string>>(() => new Set(locked));
  const [declared, setDeclared] = useState(false);

  const outstanding = outstandingRequirements(application, availability).filter(
    (requirement) => requirement.code !== "CONSENTS",
  );
  const consentsTicked = requiredConsents.every((document) =>
    accepted.has(consentKey(document.purpose, document.document_version)),
  );
  const ready = editable && outstanding.length === 0 && consentsTicked && declared;
  const isSending = update.isPending || submit.isPending;
  const failure = update.error ?? submit.error;
  const back = previousStep(pathname, application.track, application.employer?.hiring_as);

  function toggle(document: ConsentDocument) {
    const key = consentKey(document.purpose, document.document_version);
    setAccepted((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function send() {
    const added = requiredConsents.filter((document) => {
      const key = consentKey(document.purpose, document.document_version);
      return accepted.has(key) && !locked.has(key);
    });
    try {
      if (added.length > 0) {
        await update.mutateAsync({
          consents: added.map((document) => ({
            purpose: document.purpose,
            document_version: document.document_version,
          })),
        });
      }
      await submit.mutateAsync();
      recordPartnerApplicationAcceptance();
      router.push("/apply");
    } catch {
      // Shown from the mutation state below.
    }
  }

  const timing = scheduleSummary(availability, application.service_area_ids, application.service_area_ids.map(id => areaNames.get(id) ?? ""), t);
  const hoursSet = application.service_area_ids.filter((areaId) =>
    (availability?.rules ?? []).some((rule) => rule.service_area_id === areaId && rule.is_active),
  ).length;

  return (
    <div className="flex flex-col gap-4">
      {application.status === "DRAFT" ? null : <ApplicationStatusTracker application={application} />}

      <StepFrame title={t("apply.steps.review")} description={editable ? t("apply.review.description") : undefined}>
        <dl className="flex flex-col divide-y divide-line">
          {application.track === "EMPLOYER" ? (
            <EmployerRows application={application} editable={editable} />
          ) : (
            <SummaryRow label={t("apply.steps.about")} href={editable ? "/apply/about" : null}>
              {[application.display_name || t("apply.review.notSet"), !listing && experienceLabel(application, locale)].filter(Boolean).join(" · ")}
            </SummaryRow>
          )}
          {listing ? null : (
            <SummaryRow label={t("work.review.title")} href={editable ? "/apply/work" : null}>
              <WorkSummary application={application} />
            </SummaryRow>
          )}
          {listing ? null : (
            <SummaryRow label={t("apply.steps.areas")} href={editable ? "/apply/areas" : null}>
              {application.travel_radius_km && <p>{t("prefs.km", { km: application.travel_radius_km })}</p>}
              {application.service_area_ids.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <span>
                    {application.base_postal_code || application.service_area_ids
                      .map((id) => areaNames.get(id) ?? id.slice(0, 8))
                      .join(", ")}
                  </span>
                  {(application.requested_postal_codes?.length ?? 0) > 0 ? (
                    <span className="text-xs text-text-muted">
                      {t("apply.review.summary.requestedPins", {
                        pins: application.requested_postal_codes!.join(", "),
                      })}
                    </span>
                  ) : null}
                </div>
              ) : (application.requested_postal_codes?.length ?? 0) > 0 ? (
                <span className="text-xs text-text-muted">
                  {t("apply.review.summary.requestedPins", {
                    pins: application.requested_postal_codes!.join(", "),
                  })}
                </span>
              ) : (
                t("apply.review.notSet")
              )}
            </SummaryRow>
          )}
          {listing ? null : (
            <SummaryRow label={t("apply.steps.schedule")} href={editable ? "/apply/schedule" : null}>
              {application.instant_only && application.service_variant_ids.length > 0
                ? t("prefs.instantNote")
                : application.service_area_ids.length > 0 && application.working_hours_required === false
                ? t("prefs.exempt")
                : application.service_area_ids.length === 0 &&
              (application.requested_postal_codes?.length ?? 0) > 0
                ? t("apply.review.summary.hoursNotNeededYet")
                : t("apply.review.summary.hours", {
                    set: hoursSet,
                    total: application.service_area_ids.length,
                  })}
              {application.working_hours_required && timing ? " · " + timing : null}
              {application.working_hours_required ? (
                <p className="mt-1 text-xs text-text-secondary">
                  {t(application.scheduled_consent_at ? "prefs.agreed" : "apply.requirements.scheduledConsent")}
                </p>
              ) : null}
            </SummaryRow>
          )}
          <SummaryRow label={t("apply.steps.documents")} href={editable ? "/apply/documents" : null}>
            <span className="flex flex-wrap gap-1.5">
              {requiredDocumentKinds(application).map((kind) => {
                const document = currentDocument(application, kind);
                const badge = document ? documentStatusPresentation(document) : null;
                return (
                  <Badge key={kind} tone={badge?.tone ?? "neutral"}>
                    {t(documentLabelKey(kind))}: {badge ? t(badge.labelKey) : t("apply.documents.notUploaded")}
                  </Badge>
                );
              })}
            </span>
          </SummaryRow>
        </dl>

        {editable && outstanding.length > 0 ? (
          <div className="rounded-control border border-warning-line bg-warning-surface p-3">
            <p className="text-sm font-bold text-text">{t("apply.review.outstandingNotice")}</p>
            <ul className="mt-1 flex list-none flex-col p-0">
              {outstanding.map((requirement) => (
                <li key={requirement.code}>
                  <Link
                    href={requirement.href}
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-text underline underline-offset-2"
                  >
                    {t(requirement.labelKey)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {editable ? (
          <>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-bold text-text">{t("apply.requirements.consents")}</h2>
              <ConsentList
                documents={requiredConsents}
                accepted={accepted}
                locked={locked}
                disabled={isSending}
                onToggle={toggle}
              />
            </section>

            <label className="flex items-start gap-3 rounded-control border border-line p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={declared}
                disabled={isSending}
                onChange={(event) => setDeclared(event.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 rounded border-line-strong accent-action"
              />
              <span className="text-sm text-text break-words">{t("apply.review.declaration")}</span>
            </label>

            <PushOptInCard />
          </>
        ) : null}
      </StepFrame>

      {editable ? (
        <ApplyDock>
          {isVersionConflict(failure) ? (
            <ErrorState
              inline
              severity="warning"
              title={t("apply.review.conflict.title")}
              message={t("apply.review.conflict.message")}
            />
          ) : failure ? (
            <ErrorState
              inline
              title={t("apply.review.submitError.title")}
              message={
                failure instanceof ApiRequestError && failure.message
                  ? failure.message
                  : t("apply.review.submitError.message")
              }
              reference={failure instanceof ApiRequestError ? failure.requestId : null}
            />
          ) : null}
          <div className="flex items-center gap-2 sm:gap-2.5">
            <Link
              href={back?.href ?? "/apply"}
              className={buttonStyles({ variant: "outline", size: "lg", className: "shrink-0 px-4 sm:px-5 font-bold text-sm sm:text-base" })}
            >
              {t("common.back")}
            </Link>
            <Button
              size="lg"
              block
              className="flex-1 font-bold text-sm sm:text-base"
              disabled={!ready}
              loading={isSending}
              loadingLabel={t("apply.review.submitting")}
              onClick={() => void send()}
            >
              {application.status === "CHANGES_REQUIRED" ? t("apply.review.resubmit") : t("apply.review.submit")}
            </Button>
          </div>
        </ApplyDock>
      ) : null}
    </div>
  );
}

/**
 * An employer's summary: who is hiring, then what they gave for that type, each with a way back
 * to its screen. Read from what the server holds, so it never disagrees with the checklist.
 */
function EmployerRows({ application, editable }: { application: Application; editable: boolean }) {
  const t = useT();
  const employer = application.employer;
  const hiringAs = hiringAsOf(employer);
  const notSet = t("apply.review.notSet");
  const place = (area?: string, city?: string) => [area, city].filter(Boolean).join(", ") || notSet;
  const business = employer?.business;
  const size = SIZES.find((option) => option.value === business?.company_size)?.label;
  const lines = [
    business?.business_category ? t(`apply.employer.category.${business.business_category}`) : "",
    size ?? "",
  ].filter(Boolean);
  const gst = business?.gst_registered
    ? t("apply.employer.review.gstin", { gstin: business.gstin })
    : business?.business_proof_type
      ? t("apply.employer.review.noGst")
      : "";

  return (
    <>
      <SummaryRow label={t("apply.steps.hiringAs")} href={editable ? "/apply/hiring-as" : null}>
        {hiringAs
          ? t(
              hiringAs === "INDIVIDUAL"
                ? "apply.employer.hiringAs.individual.title"
                : "apply.employer.hiringAs.business.title",
            )
          : notSet}
      </SummaryRow>

      {hiringAs === "INDIVIDUAL" ? (
        <SummaryRow label={t("apply.steps.employerAbout")} href={editable ? "/apply/employer/about" : null}>
          {[application.display_name || notSet, place(employer?.area, employer?.city)].join(" · ")}
        </SummaryRow>
      ) : null}

      {hiringAs === "BUSINESS" ? (
        <>
          <SummaryRow
            label={t("apply.steps.employerBusiness")}
            href={editable ? "/apply/employer/business" : null}
          >
            <span className="flex flex-col">
              <span>{business?.trade_name || business?.legal_name || notSet}</span>
              {lines.length > 0 ? <span>{lines.join(" · ")}</span> : null}
              <span>{place(business?.area, business?.city)}</span>
              {gst ? <span>{gst}</span> : null}
            </span>
          </SummaryRow>
          <SummaryRow
            label={t("apply.steps.employerContact")}
            href={editable ? "/apply/employer/contact" : null}
          >
            {[
              application.display_name || notSet,
              employer?.poster_role ? t(`apply.employer.contact.role.${employer.poster_role}`) : notSet,
            ].join(" · ")}
          </SummaryRow>
        </>
      ) : null}
    </>
  );
}

function SummaryRow({
  label,
  href,
  children,
}: {
  label: string;
  href: string | null;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div className="flex items-start justify-between gap-3 py-3">
      <div className="min-w-0 flex-1">
        <dt className="text-xs font-semibold text-text-secondary">{label}</dt>
        <dd className="mt-0.5 text-sm text-text break-words">{children}</dd>
      </div>
      {href ? (
        <Link
          href={href}
          className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-action underline underline-offset-2"
        >
          {t("apply.review.edit")}
        </Link>
      ) : null}
    </div>
  );
}

/**
 * What the Partner chose on "Work you do": fixed-price jobs as a count, and each team or project
 * group by name with how its work comes in. Read from the application alone.
 */
function WorkSummary({ application }: { application: Schemas["PartnerApplication"] }) {
  const t = useT();
  const groups = new Map<string, { name: string; kind: WorkKind }>();
  const live = new Set(workRequestDrafts(application.work_requests).map((row) => row.variantId));
  for (const row of (application.work_requests ?? []).filter((row) => live.has(row.variant_id))) {
    const key = `${row.category_name}::${row.group_name}::${row.work_kind}`;
    if (!groups.has(key)) groups.set(key, { name: row.group_name, kind: row.work_kind });
  }
  return (
    <div className="flex flex-col gap-1.5">
      {application.service_variant_ids.length > 0 ? (
        <span className="flex flex-wrap items-center gap-1.5">
          <WorkKindTag kind="FIXED_PRICE" />
          {t("work.review.fixedSummary", {
            trades: application.skill_codes.length,
            jobs: application.service_variant_ids.length,
          })}
        </span>
      ) : null}
      {[...groups.entries()].map(([key, group]) => (
        <span key={key} className="flex flex-wrap items-center gap-1.5">
          <WorkKindTag kind={group.kind} />
          {group.name}
        </span>
      ))}
      {groups.size > 0 ? (
        <span className="text-xs text-text-muted">{t("work.review.checkedTogether")}</span>
      ) : null}
    </div>
  );
}
