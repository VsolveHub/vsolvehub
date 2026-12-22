// Ported from frontend/apps/partner/features/application/view/about-step.tsx
import { FluidTextInput, MAX_FONT_SCALE, Text, useT, useTranslator } from "@vsolve/mobile-ui";
import { useQuery } from "@tanstack/react-query";
import { request } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { bandForYears, bands, experienceLabel } from "@vsolve/query/partner-preferences";
import { Choice } from "./choice";
import { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";

import { useApplyDock } from "../model/dock-context";
import { isListingTrack } from "../model/steps";
import { useApplicationEditor, useProceedDisabled } from "./application-editor";

export function AboutStep() {
  const t = useT();
  const { draft, update, isReadOnly, application } = useApplicationEditor();
  const { scrollFieldIntoView } = useApplyDock();
  const isStayHost = application?.track === "STAY_HOST";
  const isRentalOwner = application?.track === "RENTAL_OWNER";
  const isEmployer = application?.track === "EMPLOYER";
  const isListing = isListingTrack(application?.track);

  // The name given at sign-up. Offered as starting value so user does not re-type.
  const profile = useQuery({
    queryKey: ["auth", "profile"],
    queryFn: () => request(() => getApiClient().GET("/api/v1/auth/profile/")),
    staleTime: 5 * 60 * 1000,
  });

  const signUpName = (profile.data?.full_name ?? "").trim();

  // Prefill the display name with the person's own name (sign-up, else the saved application).
  // With neither, the field stays empty for them to fill: never a placeholder name they might submit.
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current && !isReadOnly && !draft.displayName.trim()) {
      const initialName = (signUpName || application?.display_name || "").trim();
      if (initialName) {
        update({ displayName: initialName });
      }
    }
  }, [signUpName, application?.display_name, isReadOnly, draft.displayName, update]);

  // A stay host, rental owner or employer is not asked for experience, and the server does not
  // need it. Nothing is filled in for them: this used to write 1 year into their application, a
  // number nobody gave. Someone offering services answers for themselves below.
  const trimmedName = draft.displayName.trim();
  const isNameInvalid = trimmedName.length > 0 && trimmedName.length < 2;
  const { locale } = useTranslator();
  const selected = draft.experienceBand || bandForYears(draft.experienceYears);
  const isExperienceMissing = !isListing && !selected;

  useProceedDisabled(trimmedName.length < 2 || isExperienceMissing);

  const bioPlaceholder = isStayHost
    ? "A line guests will see, e.g. Running this PG for working women since 2018."
    : isRentalOwner
    ? "A line customers will see, e.g. Tools and equipment for site work in Hyderabad."
    : isEmployer
    ? "Tell us about your business and the kind of people you want to hire."
    : "A line customers will see, e.g. Home appliance repairs in Madhapur since 2019.";

  return (
    <View style={styles.fieldsContainer}>
      {/* Full Name Field */}
      <View style={styles.fieldGroup}>
        <Text style={styles.label}>
          {t("apply.about.fullName.label")}{" "}<Text style={styles.requiredAsterisk}>*</Text>
        </Text>
        <FluidTextInput
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          onFocus={scrollFieldIntoView}
          autoComplete="name"
          maxLength={120}
          placeholder={t("apply.about.fullName.placeholder")}
          placeholderTextColor="#78716c"
          value={draft.displayName}
          editable={!isReadOnly}
          onChangeText={(value) => { typed.current = true; update({ displayName: value }); }}
          style={[styles.input, isNameInvalid ? styles.inputError : null]}
        />
        {isNameInvalid ? (
          <Text style={styles.errorText}>{t("apply.about.fullName.error")}</Text>
        ) : null}
      </View>

      {/* Years of experience: services only, and the server requires it */}
      {!isListing ? (
        <View style={[styles.fieldGroup, { marginTop: 18 }]}>
          <Text style={styles.label}>
            {t("apply.about.experience.label")}{" "}<Text style={styles.requiredAsterisk}>*</Text>
          </Text>
          <View className="flex flex-row flex-wrap gap-2">
              {bands.map(band => (
                <Choice key={band} selected={selected === band} disabled={isReadOnly}
                  label={experienceLabel({ experience_band: band, experience_years: null }, locale)}
                  onPress={() => update({ experienceBand: band })} />
              ))}
            </View>
        </View>
      ) : null}

      {isListing && <View style={[styles.fieldGroup, { marginTop: 18 }]}>
        <Text style={styles.label}>
          {isListing ? "About you (optional)" : "About Your Work (Bio)"}{" "}
          <Text style={styles.optionalText}>{t("ui.serviceRating.optional")}</Text>
        </Text>
        <FluidTextInput
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          onFocus={scrollFieldIntoView}
          multiline
          numberOfLines={4}
          maxLength={2000}
          placeholder={bioPlaceholder}
          placeholderTextColor="#78716c"
          value={draft.biography}
          editable={!isReadOnly}
          onChangeText={(value) => update({ biography: value })}
          textAlignVertical="top"
          style={styles.textarea}
        />
        <Text style={styles.counter}>{draft.biography.length} / 2000</Text>
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  fieldsContainer: {
    flexDirection: "column",
    width: "100%",
  },
  fieldGroup: {
    flexDirection: "column",
  },
  label: {
    fontSize: 15,
    fontWeight: "700",
    color: "#00112e",
    marginBottom: 8,
  },
  requiredAsterisk: {
    color: "#dc2626",
    fontWeight: "700",
  },
  optionalText: {
    fontSize: 14,
    fontWeight: "400",
    color: "#78716c",
  },
  input: {
    height: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#756c5e",
    backgroundColor: "#ffffff",
    paddingHorizontal: 16,
    fontSize: 16,
    color: "#00112e",
  },
  inputError: {
    borderColor: "#dc2626",
  },
  errorText: {
    fontSize: 12,
    color: "#dc2626",
    marginTop: 4,
  },
  textarea: {
    height: 140,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#756c5e",
    backgroundColor: "#ffffff",
    padding: 14,
    fontSize: 15,
    lineHeight: 22,
    color: "#00112e",
  },
  counter: {
    fontSize: 13,
    color: "#64748b",
    fontWeight: "500",
    textAlign: "right",
    marginTop: 6,
  },
});
