"use client";

import { describeError } from "@vsolve/query";
import { Button, ErrorState, Spinner, buttonStyles, useT, useToast } from "@vsolve/ui";
import type { MainCategory, OfferableService, WorkKind } from "@vsolve/query/partner-work";
import {
  allDetailsComplete,
  applyPicks,
  unavailableForAddWork,
  workGroupKey,
  workRequestDrafts,
  type WorkRequestDraft,
} from "@vsolve/query/partner-work-picker";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { usePartnerApplication } from "@/features/application/queries";

import { useSendWorkRequests, useWorkRequests } from "../queries";
import { WorkDetailsForm } from "./work-details-form";
import { WorkGroupPicker } from "./work-group-picker";

/** "Add work" offers the work that needs a check; fixed-price jobs are changed through support. */
const ADD_WORK_KINDS: readonly WorkKind[] = ["TEAM_WORK", "VISIT_AND_QUOTE"];

/**
 * Me › My work › Add work: the same picker as signup, team and project work only, with its
 * details below and one "Send for review". `?fix=<group>` opens a group Operations sent back,
 * already filled in.
 */
export function AddWorkScreen({
  mainCategories,
  services,
}: {
  mainCategories: readonly MainCategory[];
  services: readonly OfferableService[];
}) {
  const t = useT();
  const application = usePartnerApplication();
  const work = useWorkRequests();
  const fixKey = useSearchParams().get("fix");

  if (application.isPending || work.isPending) {
    return (
      <p className="flex items-center gap-2 px-4 py-6 text-sm text-text-secondary">
        <Spinner size="sm" />
        {t("work.mine.loading")}
      </p>
    );
  }
  if (application.isError || work.isError) {
    return (
      <ErrorState
        className="m-4"
        title={t("work.mine.loadError")}
        message={t("apply.common.checkConnectionAndRetry")}
        actionLabel={t("common.tryAgain")}
        onAction={() => {
          void application.refetch();
          void work.refetch();
        }}
      />
    );
  }

  const status = application.data?.status;
  if (status !== "SUBMITTED" && status !== "UNDER_REVIEW" && status !== "APPROVED") {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 py-5">
        <h1 className="text-xl font-bold text-navy-900">{t("work.add.title")}</h1>
        <p className="rounded-card border border-info-line bg-info-surface p-4 text-sm text-info-text">
          {t("work.add.notSent")}
        </p>
        <Link href="/apply/work" className={buttonStyles({ className: "self-start" })}>
          {t("work.add.openApplication")}
        </Link>
      </main>
    );
  }

  const rows = work.data?.work_requests ?? [];
  const fixing = fixKey
    ? workRequestDrafts(
        rows.filter(
          (row) =>
            row.status === "CHANGES_REQUIRED" &&
            workGroupKey(row.category_name, row.group_name) === fixKey,
        ),
      )
    : [];

  return (
    <AddWorkForm
      mainCategories={mainCategories}
      services={services}
      locked={unavailableForAddWork(rows)}
      initial={fixing}
      isFix={fixing.length > 0}
    />
  );
}

function AddWorkForm({
  mainCategories,
  services,
  locked,
  initial,
  isFix,
}: {
  mainCategories: readonly MainCategory[];
  services: readonly OfferableService[];
  locked: ReadonlySet<string>;
  initial: readonly WorkRequestDraft[];
  isFix: boolean;
}) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const send = useSendWorkRequests();
  const [drafts, setDrafts] = useState<WorkRequestDraft[]>(() => [...initial]);
  const picked = useMemo(() => drafts.map((row) => row.variantId), [drafts]);
  const complete = drafts.length > 0 && allDetailsComplete(drafts, services);

  function change(next: string[]) {
    setDrafts(
      applyPicks({ picked: next, services, previous: drafts, categories: [], skills: [] })
        .workRequests,
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5">
      <header>
        <h1 className="text-xl font-bold text-navy-900">
          {isFix ? t("work.add.fixTitle") : t("work.add.title")}
        </h1>
        <p className="mt-1 text-sm text-text-secondary">{t("work.add.description")}</p>
      </header>

      <WorkGroupPicker
        mainCategories={mainCategories}
        services={services}
        picked={picked}
        onChange={change}
        kinds={ADD_WORK_KINDS}
        locked={locked}
        disabled={send.isPending}
      />

      {drafts.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-bold text-navy-900">{t("work.details.title")}</h2>
          <p className="text-sm text-text-secondary">{t("work.details.description")}</p>
          <WorkDetailsForm
            workRequests={drafts}
            services={services}
            onChange={setDrafts}
            disabled={send.isPending}
            insuranceHref="/apply/insurance"
          />
        </section>
      ) : null}

      {send.isError ? (
        <ErrorState
          inline
          title={t("work.add.sendFailed")}
          message={describeError(send.error, "mutation").message}
        />
      ) : null}

      <div className="sticky bottom-0 -mx-4 border-t border-line bg-canvas/95 px-4 py-3 backdrop-blur">
        <Button
          block
          size="lg"
          disabled={!complete}
          loading={send.isPending}
          loadingLabel={t("work.add.sending")}
          onClick={() =>
            send.mutate(drafts, {
              onSuccess: () => {
                toast.notify(t("work.add.sent"));
                router.push("/me/work");
              },
            })
          }
        >
          {t("work.add.send")}
        </Button>
        {drafts.length === 0 ? (
          <p className="mt-1.5 text-center text-xs text-text-muted">{t("work.add.pickFirst")}</p>
        ) : null}
      </div>
    </main>
  );
}
