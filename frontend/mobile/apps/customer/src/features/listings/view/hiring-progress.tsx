import { useState } from "react";
import { Linking, View } from "react-native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, COLOR_TOKENS, FluidTextInput, MAX_FONT_SCALE, Text, useToast } from "@vsolve/mobile-ui";
import {
  Award,
  Calendar,
  CheckCircle2,
  MapPin,
  Phone,
} from "lucide-react-native";

import type { ListingApplication } from "../queries";
import { answerInterview, HIRING_STEP_LABELS } from "../seeker-queries";

const STEPS = ["Applied", "Shortlisted", "Interview", "Connected", "Hired"] as const;

function stepIndex(status: string): number {
  const label = HIRING_STEP_LABELS[status] ?? "";
  if (label === "Under review") return 0;
  return STEPS.indexOf(label as (typeof STEPS)[number]);
}

export function HiringProgress({ app }: { app: ListingApplication }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [asking, setAsking] = useState<null | "reschedule" | "decline">(null);
  const [note, setNote] = useState("");

  const interview = app.interview;

  const answer = useMutation({
    mutationFn: (action: "accept" | "reschedule" | "decline") =>
      answerInterview(interview!.id, action, note.trim()),
    onSuccess: (_, action) => {
      setAsking(null);
      setNote("");
      void qc.invalidateQueries({ queryKey: ["my-listing-applications"] });
      toast.notify(action === "accept"
          ? "You accepted the interview invitation."
          : action === "reschedule"
            ? "Your reschedule request has been sent to the employer."
            : "Interview declined.", "success");
    },
    onError: (err: any) => {
      toast.notify(err?.message || "Failed to update interview.", "danger");
    },
  });

  const current = stepIndex(app.status);
  const closed = ["REJECTED", "WITHDRAWN", "EXPIRED"].includes(app.status);
  const connected = app.status === "CONNECTED" || app.status === "CONTACTED";
  const hired = app.status === "HIRED";

  return (
    <View className="gap-3">
      {/* 5-Step Pipeline Pill Line */}
      {!closed ? (
        <View className="flex-row flex-wrap gap-1.5">
          {STEPS.map((name, i) => {
            const on = i <= current;
            return (
              <View
                key={name}
                className={`grow rounded-full px-2.5 py-1.5 items-center justify-center ${
                  on ? "bg-action" : "bg-warm-100"
                }`}
              >
                <Text
                  className={`text-xs ${
                    on ? "font-bold text-action-text" : "font-medium text-text-secondary"
                  }`}
                >
                  {name}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {/* Interview Invitation / Status Card */}
      {interview && interview.status !== "CANCELLED" && !connected && !hired ? (
        <View className="rounded-2xl border border-info-line bg-info-surface/70 p-3.5 gap-2">
          <View className="flex-row items-center justify-between">
            <Text className="text-sm font-extrabold text-info-text">
              {interview.status === "PROPOSED"
                ? "Interview Invitation"
                : `Interview · ${interview.status_label || interview.status}`}
            </Text>
            <Badge tone="info">
              {interview.mode_label || interview.mode}
            </Badge>
          </View>

          <View className="flex-row items-center gap-1.5">
            <Calendar size={13} color="#0284c7" />
            <Text className="text-xs font-semibold text-info-text">
              {interview.scheduled_date} at {interview.start_time.slice(0, 5)}
            </Text>
          </View>

          {interview.location_text ? (
            <View className="flex-row items-center gap-1.5">
              <MapPin size={13} color="#0284c7" />
              <Text className="text-xs text-info-text">{interview.location_text}</Text>
            </View>
          ) : null}

          {interview.note ? (
            <Text className="text-xs italic text-info-text">“{interview.note}”</Text>
          ) : null}

          {/* Actions for Candidate */}
          {interview.status === "PROPOSED" ? (
            asking ? (
              <View className="mt-2 gap-2 border-t border-info-line/80 pt-2.5">
                <FluidTextInput
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  multiline
                  numberOfLines={2}
                  maxLength={480}
                  value={note}
                  placeholder={
                    asking === "reschedule"
                      ? "e.g. Any day after 4 PM works for me."
                      : "Optional reason"
                  }
                  placeholderTextColor={COLOR_TOKENS.textMuted}
                  onChangeText={setNote}
                  className="rounded-xl border border-info-line bg-white p-2.5 text-xs text-text"
                />
                <View className="flex-row gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    loading={answer.isPending}
                    onPress={() => answer.mutate(asking)}
                  >
                    {asking === "reschedule" ? "Ask for Another Time" : "Decline Interview"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onPress={() => setAsking(null)}
                  >
                    Back
                  </Button>
                </View>
              </View>
            ) : (
              <View className="mt-2 flex-row flex-wrap gap-2 border-t border-info-line/80 pt-2.5">
                <Button
                  size="sm"
                  variant="primary"
                  loading={answer.isPending}
                  onPress={() => answer.mutate("accept")}
                  className="px-3"
                >
                  Accept
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => setAsking("reschedule")}
                  className="px-3"
                >
                  Ask Another Time
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => setAsking("decline")}
                  className="px-3"
                >
                  Decline
                </Button>
              </View>
            )
          ) : null}
        </View>
      ) : null}

      {/* Connected Confirmation Banner */}
      {hired ? (
        <View className="flex-row items-start gap-2 rounded-xl border border-success-line bg-success-surface p-3">
          <Award size={16} color={COLOR_TOKENS.successText} />
          <Text className="flex-1 text-xs font-semibold leading-relaxed text-success-text">
            Congratulations! The employer has hired you. Continue directly with them for joining details.
          </Text>
        </View>
      ) : null}

      {connected ? (
        <View className="flex-row items-start gap-2 rounded-xl border border-success-line bg-success-surface p-3">
          <CheckCircle2 size={16} color={COLOR_TOKENS.successText} className="mt-0.5" />
          <Text className="flex-1 text-xs font-semibold leading-relaxed text-success-text">
            V Solve Hub has completed the connection. You can now contact the employer directly.
          </Text>
        </View>
      ) : null}

      {/* Direct Call to Employer Button */}
      {app.employer_phone ? (
        <Button
          variant="primary"
          size="md"
          onPress={() => void Linking.openURL(`tel:${app.employer_phone}`)}
          className="flex-row items-center justify-center gap-2 self-start px-4"
        >
          <Phone size={14} color={COLOR_TOKENS.white} />
          <Text className="text-xs font-bold text-white">
            Call {app.employer_name || "Employer"} · {app.employer_phone}
          </Text>
        </Button>
      ) : null}
    </View>
  );
}
