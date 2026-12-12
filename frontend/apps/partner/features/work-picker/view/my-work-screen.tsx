"use client";

import { Badge, ErrorState, Spinner, buttonStyles, useT } from "@vsolve/ui";
import type { OfferableService } from "@vsolve/query/partner-work";
import { myWorkGroups, type MyWorkGroup, type WorkGroupStatus } from "@vsolve/query/partner-work-picker";
import { Plus } from "lucide-react";
import Link from "next/link";

import { usePartnerApplication } from "@/features/application/queries";
import { PARTNER_SUPPORT_PHONE } from "@/features/support/contact";

import { useWorkRequests } from "../queries";
import { WorkKindTag } from "./work-kind-tag";

const STATUS_TONE: Record<WorkGroupStatus, "success" | "info" | "warning" | "neutral" | "danger"> = {
  LIVE: "success",
  CHECKING: "info",
  NEEDS_FIX: "warning",
  PAUSED: "neutral",
  NOT_APPROVED: "danger",
};

/**
 * Me › My work: every group the Partner works in, and one word for where it stands.
 *
 * "Add work" asks for more team or project work; "Fix" opens a group Operations sent back, with
 * its details filled in. Both go straight into review.
 */
export function MyWorkScreen({ services }: { services: readonly OfferableService[] }) {
  const t = useT();
  const application = usePartnerApplication();
  const work = useWorkRequests();

  const isPending = application.isPending || work.isPending;
  const isError = application.isError || work.isError;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-navy-900">{t("work.mine.title")}</h1>
          <p className="mt-1 text-sm text-text-secondary">{t("work.mine.description")}</p>
        </div>
        <Link href="/me/work/add" className={buttonStyles({ size: "md" })}>
          <Plus aria-hidden className="size-4" />
          {t("work.mine.add")}
        </Link>
      </header>

      {isPending ? (
        <p className="flex items-center gap-2 py-4 text-sm text-text-secondary">
          <Spinner size="sm" />
          {t("work.mine.loading")}
        </p>
      ) : isError ? (
        <ErrorState
          title={t("work.mine.loadError")}
          message={t("apply.common.checkConnectionAndRetry")}
          actionLabel={t("common.tryAgain")}
          onAction={() => {
            void application.refetch();
            void work.refetch();
          }}
        />
      ) : (
        <GroupList
          groups={myWorkGroups({
            services,
            fixedVariantIds: application.data?.service_variant_ids ?? [],
            applicationApproved: application.data?.status === "APPROVED",
            workRequests: work.data?.work_requests ?? [],
          })}
          hasFixedPrice={(application.data?.service_variant_ids.length ?? 0) > 0}
        />
      )}
    </main>
  );
}

function GroupList({ groups, hasFixedPrice }: { groups: readonly MyWorkGroup[]; hasFixedPrice: boolean }) {
  const t = useT();
  if (groups.length === 0) {
    return (
      <p className="rounded-card border border-line bg-surface p-4 text-sm text-text-secondary">
        {t("work.mine.empty")}
      </p>
    );
  }
  return (
    <>
      <ul className="flex list-none flex-col gap-2.5 p-0">
        {groups.map((group) => (
          <li
            key={group.key}
            className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3.5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-text-muted">{group.categoryName}</p>
                <p className="text-base font-bold text-navy-900">{group.name}</p>
              </div>
              <Badge tone={STATUS_TONE[group.status]} dot>
                {t(`work.mine.status.${group.status}`)}
              </Badge>
            </div>
            <div className="flex flex-wrap gap-1">
              {group.kinds.map((kind) => (
                <WorkKindTag key={kind} kind={kind} />
              ))}
            </div>
            <p className="text-xs text-text-secondary">
              {t("work.mine.liveCount", { live: group.liveJobs, total: group.totalJobs })}
            </p>
            {group.note ? (
              <p className="rounded-control bg-warning-surface px-3 py-2 text-sm text-warning-text">
                {group.note}
              </p>
            ) : null}
            {group.status === "NEEDS_FIX" ? (
              <Link
                href={`/me/work/add?fix=${encodeURIComponent(group.key)}`}
                className={buttonStyles({ variant: "outline", size: "sm", className: "self-start" })}
              >
                {t("work.mine.fix")}
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
      {hasFixedPrice ? (
        <p className="text-xs text-text-muted">
          <a href={`tel:${PARTNER_SUPPORT_PHONE}`} className="underline">
            {t("work.mine.fixedNote")}
          </a>
        </p>
      ) : null}
    </>
  );
}
