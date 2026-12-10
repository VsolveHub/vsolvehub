// Ported from frontend/apps/partner/features/session/view/language-picker.tsx
import { Button, COLOR_TOKENS, FontScaleCap, Text, cn, useT, type Locale } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { ArrowLeft, Check, Globe } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { useLocaleStore } from "@/i18n/locale-store";

interface LanguageOption {
  code: Locale;
  script: string;
  englishName: string;
  badgeLetter: string;
  region: string;
}

// Each language is named in its own script, whatever the app's language is, so none of this is
// translated.
const OPTIONS: readonly LanguageOption[] = [
  {
    code: "en-IN",
    script: "English",
    englishName: "English (India)",
    badgeLetter: "Aa",
    region: "Default system language",
  },
  {
    code: "te-IN",
    script: "తెలుగు",
    englishName: "Telugu",
    badgeLetter: "తె",
    region: "ఆంధ్రప్రదేశ్ & తెలంగాణ (AP & TS)",
  },
  {
    code: "hi-IN",
    script: "हिन्दी",
    englishName: "Hindi",
    badgeLetter: "अ",
    region: "उत्तर व मध्य भारत (North & Central India)",
  },
];

/**
 * `/me/language`. Tapping a language only selects it; "Confirm language" switches the app,
 * saves the choice and goes back to Account.
 */
export function LanguagePicker() {
  const router = useRouter();
  const t = useT();
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  const [selected, setSelected] = useState<Locale>(locale);

  const handleSave = () => {
    void setLocale(selected);
    router.push("/me" as never);
  };

  return (
    <FontScaleCap max={1}>
      <ScrollView className="flex-1 bg-canvas" contentContainerClassName="grow px-4 py-5 pb-12 sm:px-6">
        <View className="mx-auto w-full max-w-lg flex-1">
          {/* Navigation back to Account */}
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push("/me" as never)}
            className="flex-row items-center gap-2 self-start active:opacity-70"
          >
            <ArrowLeft size={16} color={COLOR_TOKENS.textMuted} />
            <Text className="text-xs font-semibold text-text-muted">{t("me.language.backToAccount")}</Text>
          </Pressable>

          {/* Header with icon */}
          <View className="flex-row items-start gap-3.5 pb-6 pt-4">
            <View className="size-11 shrink-0 items-center justify-center rounded-2xl border border-purple-100 bg-purple-50">
              <Globe size={20} color={COLOR_TOKENS.settingsLanguage} />
            </View>
            <View className="min-w-0 flex-1">
              <Text accessibilityRole="header" className="text-xl font-bold tracking-tight text-text">
                {t("me.language.title")}
              </Text>
              <Text className="mt-1 text-xs leading-relaxed text-text-muted sm:text-sm">
                {t("me.language.subtitle")}
              </Text>
            </View>
          </View>

          {/* Language Selection List */}
          <View accessibilityRole="radiogroup" accessibilityLabel={t("me.language.title")} className="gap-3">
            {OPTIONS.map((option) => {
              const isSelected = selected === option.code;
              const isCurrentLocale = locale === option.code;

              return (
                <Pressable
                  key={option.code}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: isSelected, selected: isSelected }}
                  aria-checked={isSelected}
                  onPress={() => setSelected(option.code)}
                  className={cn(
                    "flex-row items-center gap-3.5 rounded-2xl border p-4",
                    isSelected ? "border-action bg-action/5" : "border-line bg-surface active:bg-surface-hover",
                  )}
                >
                  {/* Script Badge */}
                  <View
                    className={cn(
                      "size-12 shrink-0 items-center justify-center rounded-xl border",
                      isSelected ? "border-action/30 bg-action/15" : "border-line bg-canvas",
                    )}
                  >
                    <Text className={cn("text-base font-bold", isSelected ? "text-action-active" : "text-text-muted")}>
                      {option.badgeLetter}
                    </Text>
                  </View>

                  {/* Text details */}
                  <View className="min-w-0 flex-1">
                    <View className="flex-row items-center gap-2">
                      <Text className="text-lg font-bold text-text">{option.script}</Text>
                      {isCurrentLocale ? (
                        <View className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5">
                          <Text className="text-[10px] font-semibold text-emerald-700">
                            {t("me.language.activeBadge")}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text className="text-xs font-medium text-text-muted">{option.englishName}</Text>
                    <Text numberOfLines={1} className="mt-0.5 text-[11px] text-text">
                      {option.region}
                    </Text>
                  </View>

                  {/* Selection Radio / Check Indicator */}
                  <View
                    className={cn(
                      "size-6 shrink-0 items-center justify-center rounded-full",
                      isSelected ? "bg-action" : "border-2 border-line-strong bg-surface",
                    )}
                  >
                    {isSelected ? <Check size={14} color={COLOR_TOKENS.actionText} strokeWidth={3} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>

          {/* Action Button */}
          <View className="mt-8 pt-4">
            <Button
              variant="primary"
              size="lg"
              block
              className="h-12 w-full rounded-xl"
              icon={<Check size={16} color={COLOR_TOKENS.actionText} />}
              onPress={handleSave}
            >
              {t("me.language.confirm")}
            </Button>
          </View>
        </View>
      </ScrollView>
    </FontScaleCap>
  );
}
