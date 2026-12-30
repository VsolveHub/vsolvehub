import { ApiRequestError } from "@vsolve/api-client";
import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  PAPER_CONTENT_TYPES,
  canEditExpiry,
  hasLiveSwitch,
  isoFromTyped,
  paperLabel,
  paperProblem,
  paperTone,
  typedDate,
  typedFromIso,
  vehiclePath,
  type Vehicle,
  type VehiclePaper,
} from "@vsolve/query/vehicle-listing";
import { useVehicleChanges } from "@vsolve/query/vehicle-listing-api";
import { describeLocalFile, getApiClient } from "@vsolve/mobile-core";
import { ErrorAnchor, Field, Spinner, useScrollToError, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { FileText, LockKeyhole, Upload } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { MAX_UPLOAD_BYTES } from "@/features/application/model/upload";
import { safeBack } from "@/features/session/safe-back";

import { PickPermissionError, phonePaperFile, pickFile, type PickSource } from "./pick-file";
import {
  Action,
  Note,
  Outline,
  Pair,
  Panel,
  RoundButton,
  Small,
  StateTag,
  TextBox,
  Title,
  VehicleScreen,
  VehicleSheet,
  todayInIndia,
} from "./vehicle-kit";

const SOURCES: readonly { source: PickSource; label: string }[] = [
  { source: "camera", label: "vehicles.photos.camera" },
  { source: "library", label: "vehicles.photos.library" },
  { source: "file", label: "vehicles.paper.chooseFile" },
];

function PaperCard({
  vehicleId,
  paper,
  problem,
}: {
  vehicleId: string;
  paper: VehiclePaper;
  /** What is still needed, once the partner tried to go on. */
  problem: string | null;
}) {
  const t = useT();
  const { upload, setExpiry } = useVehicleChanges(getApiClient(), vehicleId);
  const [choosing, setChoosing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [percent, setPercent] = useState<number | null>(null);
  const [rejected, setRejected] = useState<string | null>(null);
  const [typed, setTyped] = useState(() =>
    paper.state === "REJECTED" || paper.state === "EXPIRED" ? "" : typedFromIso(paper.expires_on),
  );
  const today = todayInIndia();
  const name = t(`vehicles.paper.name.${paper.kind}`);
  const hasFile = paper.state !== "MISSING";
  const locked = paper.state === "APPROVED" || paper.state === "EXPIRES_SOON";
  const busy = preparing || upload.isPending;
  const date = isoFromTyped(typed);
  const dateIsGood = date !== null && date >= today;

  const changeDate = (text: string) => {
    const next = typedDate(text);
    setTyped(next);
    const iso = isoFromTyped(next);
    if (iso && iso >= today && iso !== paper.expires_on && canEditExpiry(paper) && paper.paper_id) {
      setExpiry.mutate({ paperId: paper.paper_id, expiresOn: iso });
    }
  };
  const send = async (source: PickSource) => {
    setChoosing(false);
    setRejected(null);
    setPercent(null);
    try {
      const file = await pickFile(source);
      if (!file) return;
      if (!(PAPER_CONTENT_TYPES as readonly string[]).includes(file.type)) {
        setRejected(t("vehicles.paper.badType"));
        return;
      }
      setPreparing(true);
      const measured = await describeLocalFile(file.uri);
      if (measured.sizeBytes > MAX_UPLOAD_BYTES) {
        setRejected(t("vehicles.paper.tooLarge"));
        return;
      }
      const vehicle = await upload.mutateAsync({
        kind: paper.kind,
        file: phonePaperFile(file, measured),
        // The date on screen belongs to the old paper once that one is approved.
        expiresOn: !locked && dateIsGood ? date : null,
        onProgress: setPercent,
      });
      setTyped(typedFromIso(vehicle.papers.find((item) => item.kind === paper.kind)?.expires_on ?? null));
    } catch (error) {
      setRejected(
        error instanceof PickPermissionError
          ? t("vehicles.photos.permission")
          : error instanceof ApiRequestError
            ? friendlyErrorMessage(error)
            : t("vehicles.paper.failed"),
      );
    } finally {
      setPreparing(false);
    }
  };

  const needsDate = problem === "vehicles.paper.todo.date";
  const dateProblem = typed.length === 10 && !dateIsGood && !locked ? t("vehicles.paper.expiryInvalid") : undefined;
  return (
    <Panel>
      <View className="flex-row items-center justify-between gap-3">
        <Pair title={name} />
        {busy ? (
          <View className="size-11 items-center justify-center rounded-full bg-info-surface">
            <Spinner size="sm" />
          </View>
        ) : (
          <RoundButton
            soft
            icon={hasFile ? FileText : Upload}
            label={t(hasFile ? "vehicles.paper.replace" : "vehicles.paper.upload", { name })}
            onPress={() => setChoosing(true)}
          />
        )}
      </View>
      {busy ? (
        <View accessibilityLiveRegion="polite">
          <Small>
            {percent === null ? t("vehicles.paper.preparing") : t("vehicles.paper.uploading", { percent })}
          </Small>
        </View>
      ) : (
        <View className="flex-row">
          <StateTag tone={paperTone(paper)} label={paperLabel(paper, today, t)} />
        </View>
      )}
      {paper.state === "REJECTED" && paper.reason ? <Note tone="danger">{paper.reason}</Note> : null}
      {rejected ? (
        <Note tone="danger" alert>
          {rejected}
        </Note>
      ) : null}
      {problem && !needsDate ? (
        <ErrorAnchor>
          <Note tone="danger" alert>
            {t(problem)}
          </Note>
        </ErrorAnchor>
      ) : null}
      <Field
        label={t("vehicles.paper.expiry")}
        showOptional={false}
        error={dateProblem ?? (needsDate ? t("vehicles.paper.todo.date") : undefined)}
      >
        <TextBox
          keyboardType="number-pad"
          placeholder={t("vehicles.paper.expiryFormat")}
          maxLength={10}
          value={typed}
          editable={!busy && !locked}
          onChangeText={changeDate}
        />
      </Field>
      {setExpiry.isError ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(setExpiry.error)}
        </Note>
      ) : null}

      <VehicleSheet open={choosing} onClose={() => setChoosing(false)} title={name}>
        <Small>{t("vehicles.paper.formats")}</Small>
        <View className="gap-2.5">
          {SOURCES.map(({ source, label }) => (
            <Outline key={source} label={t(label)} onPress={() => void send(source)} />
          ))}
        </View>
      </VehicleSheet>
    </Panel>
  );
}

/** P14. The four papers, each with its own state, reason and expiry date. */
export function VehiclePapers({ vehicle }: { vehicle: Vehicle }) {
  const t = useT();
  const router = useRouter();
  const errorScroll = useScrollToError();
  const [checked, setChecked] = useState(false);
  const adding = vehicle.state === "DRAFT";
  const next = () => {
    if (!adding) {
      safeBack(router);
      return;
    }
    setChecked(true);
    if (vehicle.papers.some((paper) => paperProblem(paper) !== null)) errorScroll.showFirstError();
    else router.push(vehiclePath(vehicle.id, "price") as never);
  };
  return (
    <VehicleScreen
      title={t("vehicles.page.papers")}
      step={adding ? 2 : undefined}
      errorScroll={errorScroll}
      footer={<Action label={t(adding ? "vehicles.continue" : "vehicles.papers.done")} onPress={next} />}
    >
      <Title>{t(adding ? "vehicles.papers.title" : "vehicles.page.papers")}</Title>
      <Note icon={LockKeyhole}>{t("vehicles.papers.privacy")}</Note>
      {hasLiveSwitch(vehicle.state) ? (
        <Note tone="warning">{t("vehicles.papers.replaceNote")}</Note>
      ) : null}
      {vehicle.papers.map((paper) => (
        <PaperCard
          key={paper.kind}
          vehicleId={vehicle.id}
          paper={paper}
          problem={checked ? paperProblem(paper) : null}
        />
      ))}
    </VehicleScreen>
  );
}
