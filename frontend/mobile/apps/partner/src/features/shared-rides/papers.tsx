// The car owner's papers: D2 while applying, D4 while they are checked, and D27 for renewing one.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { request, type Schemas } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { COLOR_TOKENS, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { ArrowRight, Camera, Check, Clock3, Eye, FileCheck2, FileText, FileWarning, LockKeyhole, Plus, RotateCw } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { offeredDocumentKinds } from "@/features/application/model/readiness";
import { isDocumentRejected } from "@/features/application/model/status";
import { usePartnerApplication } from "@/features/application/queries";
import { usePartnerDocumentAccess } from "@/features/application/upload-queries";
import { DocumentUpload } from "@/features/application/view/document-upload";

import { ownerKeys, useDriverHome } from "./api";
import { Action, Arrow, CarRow, HeaderButton, IconDisk, Line, Note, Page, PageState, Pair, Panel, Result, Row, Rows, StepBar, Steps, Title } from "./kit";
import { expiring, fullDate } from "./model";
import { OWNER } from "./routes";

type Application = Schemas["PartnerApplication"];
type Kind = Schemas["PartnerDocumentKindEnum"];

const NAME: Partial<Record<Kind, string>> = {
  GOVERNMENT_ID: "owner.papers.id",
  DRIVING_LICENCE: "owner.v3.paperLicence",
  VEHICLE_RC: "owner.papers.rc",
  VEHICLE_INSURANCE: "owner.papers.insurance",
  CAR_PHOTO: "owner.v3.carPhoto",
};

/** The newest version of one paper, or null while there is none. */
function latest(application: Application, kind: Kind) {
  return (
    application.documents
      .filter((document) => document.kind === kind && document.status !== "SUPERSEDED")
      .sort((a, b) => b.version - a.version)[0] ?? null
  );
}

/** A paper this application asks for that is missing or was sent back. */
export function needsPaper(application: Application, kind: Kind): boolean {
  const document = latest(application, kind);
  return offeredDocumentKinds(application).includes(kind) && (document === null || isDocumentRejected(document));
}

/** The owner's own car photo, from their papers. Null while it loads, or when it is a PDF. */
export function useCarPhoto(): string | null {
  const application = usePartnerApplication().data;
  const photo = application ? latest(application, "CAR_PHOTO") : null;
  const id = photo?.content_type.startsWith("image/") ? photo.id : null;
  return (
    useQuery({
      queryKey: ["shared-rides-car-photo", id],
      queryFn: () =>
        request(() =>
          getApiClient().GET("/api/v1/partner/application/documents/{document_id}/access/", {
            params: { path: { document_id: id ?? "" } },
          }),
        ),
      enabled: id !== null,
      // The link is short-lived; the picture itself is kept by the phone.
      staleTime: 4 * 60_000,
      retry: false,
    }).data?.access_url ?? null
  );
}

/** One paper: tap to add or replace it, and look at the one already sent. */
export function PaperRow({
  application,
  kind,
  title,
  hint,
  onPicked,
}: {
  application: Application;
  kind: Kind;
  title?: string;
  hint?: string;
  /** Hold the chosen file until the page's own button sends it. */
  onPicked?: (send: () => void) => void;
}) {
  const t = useT();
  const client = useQueryClient();
  const access = usePartnerDocumentAccess();
  const [failed, setFailed] = useState(false);
  const document = latest(application, kind);
  const rejected = document !== null && isDocumentRejected(document);
  const changeable = document ? document.can_replace : application.status === "DRAFT" || application.status === "CHANGES_REQUIRED";
  const name = title ?? t(NAME[kind] ?? "owner.v3.paperOther");
  const state = !document
    ? t(kind === "CAR_PHOTO" ? "owner.v3.carPhotoDetail" : "owner.papers.photo")
    : rejected
      ? document.review_reason || t("owner.papers.sendAgain")
      : t(document.status === "APPROVED" ? "owner.papers.approved" : application.status === "DRAFT" ? "owner.papers.added" : "owner.papers.checking");

  const look = async () => {
    if (!document) return;
    setFailed(false);
    try {
      const { access_url } = await access.mutateAsync(document.id);
      if (access_url) await WebBrowser.openBrowserAsync(access_url);
      else setFailed(true);
    } catch {
      setFailed(true);
    }
  };

  return (
    <View>
      <View className="flex-row items-center">
        <View className="min-w-0 flex-1">
          <DocumentUpload
            kind={kind}
            label={name}
            expectedVersion={application.version}
            replacing={document !== null}
            disabled={!changeable}
            onPicked={onPicked}
            onSuccess={() => void client.invalidateQueries({ queryKey: ownerKeys.home })}
            trigger={({ open, blocked }) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${name}. ${hint ?? state}`}
                accessibilityState={{ disabled: blocked }}
                disabled={blocked}
                onPress={open}
                className="min-h-[64px] flex-row items-center gap-3 active:opacity-70"
              >
                <IconDisk
                  icon={rejected ? FileWarning : document && !hint ? FileCheck2 : Camera}
                  tone={rejected ? "bad" : "info"}
                />
                <Pair large title={name} detail={hint ?? state} />
                {!changeable ? null : document && !hint ? (
                  <RotateCw size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
                ) : (
                  <Plus size={21} strokeWidth={1.85} color={COLOR_TOKENS.text} />
                )}
              </Pressable>
            )}
          />
        </View>
        {document && !hint ? <HeaderButton label={t("owner.papers.view", { paper: name })} icon={Eye} onPress={() => void look()} /> : null}
      </View>
      {failed ? <Note tone="danger">{t("owner.papers.viewFailed")}</Note> : null}
    </View>
  );
}

const PaperRows = ({ application, except }: { application: Application; except?: Kind }) => (
  <Rows>
    {offeredDocumentKinds(application)
      .filter((kind) => kind !== except)
      .map((kind) => (
        <PaperRow key={kind} application={application} kind={kind} />
      ))}
  </Rows>
);

/** D2, the first of the three steps of joining. */
export function OwnerDocumentsStep({ application }: { application: Application }) {
  const t = useT();
  const router = useRouter();
  const editable = application.status === "DRAFT" || application.status === "CHANGES_REQUIRED";
  return (
    <Page
      title={t("owner.papers.verification")}
      backTo={editable ? "/apply/about" : "/apply"}
      footer={
        editable ? (
          <Action icon={ArrowRight} label={t("owner.text.0")} onPress={() => router.push("/shared-rides/car" as never)} />
        ) : (
          <Action label={t("owner.papers.status")} onPress={() => router.replace("/apply" as never)} />
        )
      }
    >
      {editable ? <StepBar step={1} of={3} /> : null}
      <Title detail={t("owner.papers.addDetail")}>{t("owner.papers.add")}</Title>
      {/* The car's photo is on the next page, with the car. */}
      <PaperRows application={application} except={editable ? "CAR_PHOTO" : undefined} />
      <Note icon={LockKeyhole}>{t("owner.papers.private")}</Note>
    </Page>
  );
}

/** Whether D4 is what this application shows: a car owner's, sent, and not turned away. */
export const isOwnerReview = (application: Application | null | undefined): boolean =>
  application?.track === "SHARED_DRIVER" && ["SUBMITTED", "UNDER_REVIEW", "APPROVED"].includes(application.status);

/** D4, while the application is checked, and once it is approved. */
export function OwnerReview({ application }: { application: Application }) {
  const t = useT();
  const router = useRouter();
  const query = usePartnerApplication();
  const home = useDriverHome().data;
  const car = home?.car;
  const photo = useCarPhoto();
  const approved = application.status === "APPROVED";
  const linked = home?.has_payout_account ?? false;
  const sentBack = approved ? undefined : offeredDocumentKinds(application).find((kind) => {
    const document = latest(application, kind);
    return document !== null && isDocumentRejected(document) && document.can_replace;
  });
  const paper = sentBack ? t(NAME[sentBack] ?? "owner.v3.paperOther").toLocaleLowerCase("en-IN") : "";
  const check = () => void query.refetch();
  return (
    <Page
      title={t("owner.papers.status")}
      backTo={OWNER.home}
      refreshing={query.isRefetching}
      onRefresh={check}
      footer={
        approved ? (
          <Action
            label={t(linked ? "owner.text.38" : "owner.papers.addPayout")}
            onPress={() => router.push((linked ? OWNER.post : OWNER.payout) as never)}
          />
        ) : sentBack ? (
          <Action label={t("owner.papers.update", { paper })} onPress={() => router.push("/apply/documents" as never)} />
        ) : (
          <Action label={t("owner.papers.check")} busy={query.isRefetching} onPress={check} />
        )
      }
    >
      {approved ? (
        <Result icon={Check} title={t("owner.papers.youAreApproved")} detail={linked ? undefined : t("owner.papers.linkPayout")} />
      ) : sentBack ? (
        <Result
          icon={FileWarning}
          tone="warn"
          title={t("owner.papers.updateRequired")}
          detail={latest(application, sentBack)?.review_reason || t("owner.papers.replace", { paper })}
        />
      ) : (
        <Result icon={Clock3} tone="info" title={t("owner.papers.review")} detail={t("owner.papers.reviewDetail")} />
      )}
      <Panel>
        <Steps
          done={approved ? 2 : 1}
          steps={[{ title: t("owner.papers.sent") }, { title: t("owner.papers.documentCheck") }, { title: t("owner.papers.ownerApproved") }]}
        />
      </Panel>
      {car ? (
        <Panel>
          <CarRow name={car.make_model} plate={car.registration_number} photoUrl={photo} />
        </Panel>
      ) : null}
      {/* The application's own page also holds the account menu, with signing out. */}
      <Rows>
        {[
          <Row
            key="application"
            icon={FileText}
            title={t("apply.overview.viewApplication")}
            end={<Arrow />}
            onPress={() => router.push("/apply/profile" as never)}
          />,
        ]}
      </Rows>
    </Page>
  );
}

/** D27: every paper, with the one that is running out on top. */
export function OwnerPapersScreen() {
  const t = useT();
  const application = usePartnerApplication();
  const home = useDriverHome();
  const photo = useCarPhoto();
  const [send, setSend] = useState<(() => void) | null>(null);
  const title = t("owner.papers.title");
  if (application.isPending || home.isPending) return <PageState title={title} backTo={OWNER.me} />;
  if (application.isError || home.isError) {
    return (
      <PageState
        title={title}
        backTo={OWNER.me}
        error={application.error ?? home.error}
        onRetry={() => {
          void application.refetch();
          void home.refetch();
        }}
      />
    );
  }
  const due = expiring(home.data.papers);
  const car = home.data.car;
  const paper = due ? t(due.label) : "";
  const canRenew = due !== null && latest(application.data, due.kind as Kind)?.can_replace;
  return (
    <Page
      title={title}
      backTo={OWNER.me}
      footer={
        canRenew ? (
          <Action
            label={t("owner.papers.submit")}
            disabled={!send}
            onPress={() => {
              send?.();
              setSend(null);
            }}
          />
        ) : undefined
      }
    >
      {due ? (
        <>
          <Result
            icon={FileWarning}
            tone={due.days < 0 ? "bad" : "warn"}
            title={t(due.days < 0 ? "owner.papers.paused" : "owner.v3.expiresSoon", { paper })}
            detail={
              due.days < 0
                ? t("owner.papers.pausedDetail", { paper: paper.toLocaleLowerCase("en-IN") })
                : due.days > 0
                ? t(due.days === 1 ? "owner.papers.renewOne" : "owner.papers.renew", { days: due.days })
                : t("owner.papers.renewNow")
            }
          />
          <Panel>
            {car ? <CarRow name={car.make_model} plate={car.registration_number} photoUrl={photo} /> : null}
            <Line label={t("owner.papers.validUntil")} value={fullDate(due.on)} />
            {canRenew ? (
              <PaperRow
                application={application.data}
                kind={due.kind as Kind}
                title={t("owner.papers.renewed", { paper: paper.toLocaleLowerCase("en-IN") })}
                hint={t(send ? "owner.papers.ready" : due.kind === "VEHICLE_INSURANCE" ? "owner.papers.uploadPolicy" : "owner.papers.uploadCurrent")}
                onPicked={(next) => setSend(() => next)}
              />
            ) : null}
          </Panel>
        </>
      ) : car ? (
        <Panel>
          <CarRow name={car.make_model} plate={car.registration_number} photoUrl={photo} />
        </Panel>
      ) : null}
      <PaperRows application={application.data} except={canRenew ? (due?.kind as Kind) : undefined} />
      <Note icon={LockKeyhole}>{t("owner.papers.private")}</Note>
    </Page>
  );
}
