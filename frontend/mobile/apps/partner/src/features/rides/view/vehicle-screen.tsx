import { describeError } from "@vsolve/query/native";
import {
  ActionBar,
  AppHeader,
  Button,
  ErrorAnchor,
  ErrorScrollScope,
  ErrorState,
  Field,
  Input,
  PALETTE,
  Screen,
  Text,
  cn,
  useScrollToError,
  useT,
} from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { ArrowRight, LockKeyhole } from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, View } from "react-native";

import { ART_RATIO, VEHICLE_ART } from "../art";
import { EMPTY_VEHICLE, VEHICLE_TYPES, canEditVehicle, vehicleProblems, type VehicleDraft } from "../model/vehicle";
import { useCaptainStatus, useSaveVehicle } from "../queries";
import { FailLine, Note, SectionTitle, vehicleLabel } from "./captain-kit";

/** Examples in the fields: a plate, a model and a colour, the same in every language. */
const PLATE_EXAMPLE = "TS 09 AB 1234";
const MODEL_EXAMPLE = "Honda Shine";
const COLOUR_EXAMPLE = "Black";

/** The model's English problems, in the captain's language. */
const PROBLEM_WORD: Record<string, string> = {
  "Choose your vehicle type.": "rides.apply.problem.type",
  "Enter the registration number.": "rides.apply.problem.plate",
  "That registration number is too long.": "rides.apply.problem.plateLong",
  "Enter the make and model.": "rides.apply.problem.model",
  "Enter the colour.": "rides.apply.problem.colour",
  "Keep it under 120 characters.": "rides.apply.problem.under120",
  "Keep it under 40 characters.": "rides.apply.problem.under40",
};

/**
 * The captain's "Your vehicle" step, between Documents and Agree & send, as the approved preview's
 * vehicle form (Partner-Captain-Premium-V3.html `vehicle()`): the vehicle types as picture cards,
 * then the plate, the model and the colour. Saving moves on to the agreements; the server refuses an
 * application sent without a vehicle.
 */
export function VehicleScreen() {
  const t = useT();
  const router = useRouter();
  const status = useCaptainStatus();
  const save = useSaveVehicle();
  const [draft, setDraft] = useState<VehicleDraft>(EMPTY_VEHICLE);
  const [showProblems, setShowProblems] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const errorScroll = useScrollToError(scrollRef);
  const { showFirstError } = errorScroll;
  useEffect(() => {
    if (save.error) showFirstError();
  }, [save.error, showFirstError]);

  // Fill the form from the saved vehicle once, so a background refresh never wipes typing.
  const saved = status.data?.vehicle ?? null;
  const filled = useRef(false);
  useEffect(() => {
    if (saved && !filled.current) {
      filled.current = true;
      setDraft({
        vehicle_type: saved.vehicle_type,
        registration_number: saved.registration_number,
        make_model: saved.make_model,
        colour: saved.colour,
      });
    }
  }, [saved]);

  const editable = canEditVehicle(status.data?.approval);
  const problems = vehicleProblems(draft);
  const problem = (field: keyof VehicleDraft) => {
    const text = showProblems ? problems[field] : undefined;
    return text ? (PROBLEM_WORD[text] ? t(PROBLEM_WORD[text]) : text) : undefined;
  };
  const set = (field: keyof VehicleDraft) => (value: string) => setDraft((current) => ({ ...current, [field]: value }));

  const onSave = () => {
    setShowProblems(true);
    if (Object.keys(problems).length > 0 || draft.vehicle_type === "") return showFirstError();
    save.mutate({ ...draft, vehicle_type: draft.vehicle_type }, { onSuccess: () => router.push("/apply/review") });
  };

  const header = <AppHeader title={t("rides.vehicle.title")} onBack={() => router.push("/apply/documents")} />;
  if (status.isPending) {
    return (
      <Screen header={header}>
        <View className="flex-1 items-center justify-center gap-3">
          <ActivityIndicator color={PALETTE.navy[700]} />
          <Text className="text-sm font-semibold text-text-muted">{t("rides.apply.loading")}</Text>
        </View>
      </Screen>
    );
  }
  if (status.isError) {
    return (
      <Screen header={header}>
        <ErrorState
          title={t("rides.apply.loadFailed")}
          message={describeError(status.error).message}
          actionLabel={t("common.tryAgain")}
          onAction={() => void status.refetch()}
        />
      </Screen>
    );
  }

  const chosen = draft.vehicle_type;
  const typeProblem = problem("vehicle_type");
  return (
    <Screen
      header={header}
      footer={
        <ActionBar>
          {editable ? (
            <Button
              size="xl"
              block
              loading={save.isPending}
              icon={<ArrowRight size={20} strokeWidth={2.4} color={PALETTE.navy[900]} />}
              onPress={onSave}
            >
              {t("rides.apply.save")}
            </Button>
          ) : (
            <Button
              size="xl"
              block
              icon={<ArrowRight size={20} strokeWidth={2.4} color={PALETTE.navy[900]} />}
              onPress={() => router.push("/apply/review")}
            >
              {t("rides.apply.continue")}
            </Button>
          )}
        </ActionBar>
      }
    >
      <ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24, gap: 18 }}
      >
        <ErrorScrollScope scroll={errorScroll}>
          {editable ? (
            <Text className="text-base text-text-secondary">{t("rides.apply.intro")}</Text>
          ) : (
            <Note icon={LockKeyhole}>{t("rides.apply.locked")}</Note>
          )}

          <ErrorAnchor active={Boolean(typeProblem)}>
            <View className="gap-2.5">
              <SectionTitle>{t("rides.apply.type")}</SectionTitle>
              <View accessibilityRole="radiogroup" className="flex-row flex-wrap justify-between gap-y-2">
                {VEHICLE_TYPES.map(({ type }) => {
                  const on = chosen === type;
                  const label = vehicleLabel(t, type);
                  return (
                    <Pressable
                      key={type}
                      accessibilityRole="radio"
                      accessibilityLabel={`${label}. ${t(`rides.apply.hint.${type}`)}`}
                      accessibilityState={{ checked: on, disabled: !editable }}
                      disabled={!editable}
                      onPress={() => set("vehicle_type")(type)}
                      style={{ width: "23.5%" }}
                      className={cn(
                        "items-center gap-0.5 rounded-xl border px-0.5 pb-2 pt-1.5",
                        on ? "border-action bg-action-surface" : "border-line bg-surface active:bg-surface-hover",
                        !editable && !on && "opacity-60",
                      )}
                    >
                      <Image
                        source={VEHICLE_ART[type]}
                        resizeMode="contain"
                        style={{ width: "86%", aspectRatio: ART_RATIO }}
                        accessibilityIgnoresInvertColors
                      />
                      <Text className={cn("text-center text-sm font-bold", on ? "text-signal-700" : "text-text")}>{label}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {chosen ? (
                <Text className="text-sm text-text-secondary">
                  <Text className="text-sm font-bold text-text">{vehicleLabel(t, chosen)}</Text>
                  {` · ${t(`rides.apply.hint.${chosen}`)}`}
                </Text>
              ) : typeProblem ? (
                <Text accessibilityRole="alert" className="text-sm font-semibold text-danger-text">
                  {typeProblem}
                </Text>
              ) : null}
            </View>
          </ErrorAnchor>

          <Field
            label={t("rides.vehicle.plate")}
            required
            description={t("rides.apply.plateHint")}
            error={problem("registration_number")}
          >
            <Input
              value={draft.registration_number}
              onChangeText={set("registration_number")}
              placeholder={PLATE_EXAMPLE}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={20}
              editable={editable}
            />
          </Field>

          <Field label={t("rides.vehicle.model")} required error={problem("make_model")}>
            <Input
              value={draft.make_model}
              onChangeText={set("make_model")}
              placeholder={MODEL_EXAMPLE}
              maxLength={120}
              editable={editable}
            />
          </Field>

          <Field label={t("rides.vehicle.colour")} required error={problem("colour")}>
            <Input
              value={draft.colour}
              onChangeText={set("colour")}
              placeholder={COLOUR_EXAMPLE}
              maxLength={40}
              editable={editable}
            />
          </Field>

          {save.isError ? (
            <ErrorAnchor>
              <FailLine>{describeError(save.error, "mutation").message}</FailLine>
            </ErrorAnchor>
          ) : null}
        </ErrorScrollScope>
      </ScrollView>
    </Screen>
  );
}
