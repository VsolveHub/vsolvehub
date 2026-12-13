// Ported from frontend/apps/partner/features/crew/view/crew-member-form.tsx
import { crewPhoneE164, crewPhoneProblem } from "@vsolve/query/native";
import {
  Button,
  Card,
  ErrorState,
  Sheet,
  Text,
  useT,
  ErrorAnchor,
  useScrollToError,
} from "@vsolve/mobile-ui";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { crewProblems, type CrewRow } from "../adapters/roster";
import type { CrewGender } from "./crew-gender";
import { CrewMemberFields } from "./crew-member-fields";

/**
 * Adding one person: name, mobile number, man or woman, supervisor — and nothing else.
 *
 * No skills and no documents: a person counts toward the roster the moment they are added.
 * The number is the identity (hashed server-side to catch a double booking across agencies), so
 * it is required, typed as ten digits after a fixed "+91".
 *
 * The duplicate hint is only a hint — the server returns the last four digits, so a match is
 * *probable* and the copy says so. Django's check is on the full number and decides.
 */
export function CrewMemberForm({
  open,
  onOpenChange,
  onSubmit,
  onPhoneChange,
  probableDuplicate = null,
  pending = false,
  submitError = null,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (input: {
    displayName: string;
    phoneE164: string;
    isSupervisor: boolean;
    gender: CrewGender;
  }) => void;
  /** Called as the number is typed, so the screen can hint at a probable duplicate. */
  readonly onPhoneChange?: (phoneE164: string) => void;
  readonly probableDuplicate?: CrewRow | null;
  readonly pending?: boolean;
  readonly submitError?: string | null;
}) {
  const t = useT();
  const [displayName, setDisplayName] = useState("");
  const [digits, setDigits] = useState("");
  const [isSupervisor, setIsSupervisor] = useState(false);
  // Blank by default and never guessed from the name.
  const [gender, setGender] = useState<CrewGender>("");
  const [attempted, setAttempted] = useState(false);
  const errorScroll = useScrollToError();
  const { showFirstError } = errorScroll;
  useEffect(() => {
    if (submitError) showFirstError();
  }, [submitError, showFirstError]);

  const problems = crewProblems({ display_name: displayName, phone_e164: digits }, t);
  const nameProblem = problems.find((problem) => problem.field === "display_name")?.message ?? null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("crew.form.title")} errorScroll={errorScroll}>
      <View className="gap-4">
        <CrewMemberFields
          name={displayName}
          onName={setDisplayName}
          nameError={attempted ? nameProblem : null}
          phoneDigits={digits}
          onPhoneDigits={(next) => {
            setDigits(next);
            onPhoneChange?.(crewPhoneProblem(next) === null ? crewPhoneE164(next) : "");
          }}
          showProblems={attempted}
          gender={gender}
          onGender={setGender}
          isSupervisor={isSupervisor}
          onSupervisor={setIsSupervisor}
          disabled={pending}
        />
        {probableDuplicate ? (
          <Card className="bg-surface-sunken p-3">
            <Text className="text-sm leading-6 text-text-secondary">
              {t("crew.form.duplicateHintPrefix")}{" "}
              <Text className="font-semibold text-text">{probableDuplicate.name}</Text>
              {t("crew.form.duplicateHintSuffix")}
            </Text>
          </Card>
        ) : null}
        {submitError ? (
          <ErrorAnchor>
            <ErrorState inline title={t("crew.form.errorTitle")} message={submitError} />
          </ErrorAnchor>
        ) : null}
        <View className="flex-row gap-3">
          <Button
            loading={pending}
            loadingLabel={t("crew.form.adding")}
            onPress={() => {
              setAttempted(true);
              showFirstError();
              if (problems.length > 0) return;
              onSubmit({
                displayName: displayName.trim(),
                phoneE164: crewPhoneE164(digits),
                isSupervisor,
                gender,
              });
            }}
          >
            {t("crew.form.submit")}
          </Button>
          <Button variant="ghost" onPress={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
        </View>
      </View>
    </Sheet>
  );
}
