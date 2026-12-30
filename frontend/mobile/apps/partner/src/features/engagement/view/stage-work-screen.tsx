// A project milestone: start it, add proof, send it for review. A crew day-hire day is NOT here —
// that is `features/shift/view/shift-day-screen.tsx`, which has the crew, the evening count and the
// settlement. A project milestone has none of those.
import { describeError } from "@vsolve/query/native";
import { Button, ErrorState, Input, Spinner, Text, useT } from "@vsolve/mobile-ui";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { View } from "react-native";

import { GALLERY_AS_JPEG } from "@/lib/gallery-photo";
import {
  usePartnerEngagement,
  useStartStage,
  useSubmitStageEvidence,
  useUploadStageEvidence,
} from "@/features/engagement/queries";

import { ProjectCompletionControl } from "./project-completion-control";

export function StageScreen({ engagementId, stageId }: { engagementId: string; stageId: string }) {
  const t = useT();
  const engagement = usePartnerEngagement(engagementId);
  const start = useStartStage(engagementId);
  const upload = useUploadStageEvidence(engagementId);
  const submit = useSubmitStageEvidence(engagementId);
  const [note, setNote] = useState("");

  if (engagement.isPending) {
    return (
      <View className="flex-1 flex-row items-center justify-center gap-2 bg-canvas">
        <Spinner size="sm" />
        <Text className="text-text-secondary">{t("screens.loadingThis", { mode: "stage" })}</Text>
      </View>
    );
  }
  const stage = engagement.data?.stages.find((row) => row.id === stageId);
  if (!stage) {
    return <ErrorState title={t("screens.thisStageIsNotOnThe")} message={t("screens.goBackToTheJobAnd")} />;
  }

  async function addPhoto() {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8, ...GALLERY_AS_JPEG });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    // The photo is read from disk when it is sent; `fetch(asset.uri)` reads nothing on Android.
    upload.mutate({ stageId, kind: "PHOTO", file: { uri: asset.uri, mimeType: asset.mimeType ?? "image/jpeg" } });
  }

  return (
    <View className="flex-1 gap-3 bg-canvas px-4 py-6">
      <Text className="text-2xl font-extrabold text-text">{stage.label}</Text>
      <Text className="text-sm text-text-secondary">{stage.status}</Text>
      {stage.status === "PENDING" ? (
        <Button loading={start.isPending} loadingLabel={t("work.stagePanel.start.loading")} onPress={() => start.mutate({ stageId })}>
          {t("work.visitJob.startWork")}
        </Button>
      ) : null}
      <Button variant="secondary" loading={upload.isPending} loadingLabel={t("work.evidenceComposer.phase.uploading")} onPress={() => void addPhoto()}>
        {t("screens.addAPhoto")}
      </Button>
      <Input value={note} onChangeText={setNote} placeholder={t("screens.whatYouFinished")} />
      <Button
        disabled={note.trim() === ""}
        loading={submit.isPending}
        loadingLabel={t("proposal.tap.sending")}
        onPress={() =>
          submit.mutate({
            stageId,
            note: note.trim(),
            submissionOrdinal: stage.evidence.filter((row) => row.kind === "NOTE").length,
          })
        }
      >
        {t("rentals.ads.submitForReview")}
      </Button>
      {engagement.data ? <ProjectCompletionControl engagement={engagement.data} /> : null}
      {start.error ? <Text className="text-sm text-danger-text">{describeError(start.error, "mutation").message}</Text> : null}
      {upload.error ? <Text className="text-sm text-danger-text">{upload.error instanceof Error ? upload.error.message : "The photo did not upload."}</Text> : null}
      {submit.error ? <Text className="text-sm text-danger-text">{describeError(submit.error, "mutation").message}</Text> : null}
    </View>
  );
}
