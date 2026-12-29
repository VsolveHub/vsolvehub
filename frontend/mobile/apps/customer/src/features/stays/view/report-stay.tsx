import { useMutation } from "@tanstack/react-query";
import { useAuthStore } from "@vsolve/mobile-core";
import { Button, ChoiceChips, COLOR_TOKENS, Dialog, Text, Textarea } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { type Href, useRouter } from "expo-router";
import { CheckCircle2, Flag } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { reportStay, type StayReportReason } from "../queries";

const REASONS: readonly { value: StayReportReason; label: string }[] = [
  { value: "SCAM", label: "Scam or asks for money" },
  { value: "WRONG_DETAILS", label: "Wrong photos, price or details" },
  { value: "OFFENSIVE_CONTENT", label: "Offensive words or photos" },
  { value: "OFFENSIVE_REVIEW", label: "Offensive or fake guest review" },
  { value: "UNSAFE", label: "Unsafe place or owner" },
  { value: "OTHER", label: "Something else" },
];
const MAX_DETAIL_LENGTH = 2000;

/** "Report this stay": tells the safety team about a listing, its photos or a guest review. */
export function ReportStay({ propertyId, slug }: { propertyId: string; slug: string }) {
  const router = useRouter();
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<StayReportReason | null>(null);
  const [detail, setDetail] = useState("");
  const report = useMutation({
    mutationFn: (chosen: StayReportReason) => reportStay(propertyId, chosen, detail.trim()),
  });

  const start = () => {
    if (!signedIn) {
      router.push(`/login?next=${encodeURIComponent(`/stays/${slug}`)}` as Href);
      return;
    }
    report.reset();
    setReason(null);
    setDetail("");
    setOpen(true);
  };
  const close = () => {
    if (!report.isPending) setOpen(false);
  };

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        onPress={start}
        className="min-h-11 flex-row items-center justify-center gap-2 self-center px-4"
      >
        <Flag size={16} color={COLOR_TOKENS.textSecondary} />
        <Text className="text-sm font-semibold text-text-secondary">Report this stay</Text>
      </Pressable>

      <Dialog
        scrollable
        open={open}
        onOpenChange={(next) => {
          if (!next) close();
        }}
        title={report.isSuccess ? "Report sent" : "Report this stay"}
        description={report.isSuccess ? undefined : "The owner is not told who reported them."}
        footer={
          report.isSuccess ? (
            <Button onPress={close}>Done</Button>
          ) : (
            <View className="flex-row flex-wrap justify-end gap-2">
              <Button variant="secondary" onPress={close} disabled={report.isPending}>
                Cancel
              </Button>
              <Button
                disabled={reason === null}
                loading={report.isPending}
                onPress={() => {
                  if (reason) report.mutate(reason);
                }}
              >
                Send report
              </Button>
            </View>
          )
        }
      >
        {report.isSuccess ? (
          <View className="flex-row items-start gap-2">
            <CheckCircle2 size={18} color={COLOR_TOKENS.success} />
            <Text className="flex-1 text-sm leading-6 text-text-secondary">
              Thank you. Our team will check this stay and act if it breaks our rules.
            </Text>
          </View>
        ) : (
          <View className="gap-4">
            <ChoiceChips
              label="What is wrong?"
              name="stay-report-reason"
              options={REASONS}
              value={reason}
              onChange={(value) => setReason(value as StayReportReason)}
            />
            <Textarea
              value={detail}
              onChangeText={setDetail}
              maxLength={MAX_DETAIL_LENGTH}
              rows={3}
              placeholder="Tell us more (optional)"
              accessibilityLabel="Tell us more"
            />
            {report.isError ? (
              <Text accessibilityRole="alert" className="text-sm font-semibold text-danger-text">
                {describeError(report.error, "mutation").message}
              </Text>
            ) : null}
          </View>
        )}
      </Dialog>
    </View>
  );
}
