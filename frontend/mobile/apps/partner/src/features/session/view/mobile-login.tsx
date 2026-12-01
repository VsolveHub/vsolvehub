import type { MobileOtpFlow } from "@vsolve/mobile-core";
import { OtpForm, Text, WhatsAppUpdatesSwitch, useT } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { HelpCircle } from "lucide-react-native";
import { useCallback, useEffect, useRef, type ComponentRef } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LOGIN_COPY } from "../model/login-copy";
import { CARD_MAX_WIDTH, loginLayout } from "../model/login-layout";

const HERO = require("../../../../assets/images/login-hero.jpg");
const LOGO_MARK = require("../../../../assets/logo-mark.png");
// The photo's own white background, so the area around it blends in.
const HERO_BG = "#ffffff";
const LOGO_TOP_GAP = 12;
const LOGO_PILL_HEIGHT = 34;

/**
 * Sign in or join, on the phone. The photo and the form share the screen by `loginLayout`: the
 * photo never takes more than its share and is left out when the screen is too short, and on a
 * tablet the form is a centred card. Everything scrolls, so large text sizes still fit.
 */
export function MobileLogin({
  flow,
  onHelp,
}: {
  flow: MobileOtpFlow;
  onHelp: () => void;
}) {
  const t = useT();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const layout = loginLayout(width, height);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const cardY = useRef(0);
  const headerHeight = insets.top + LOGO_TOP_GAP + LOGO_PILL_HEIGHT + 8;

  const scrollCardIntoView = useCallback(() => {
    scrollRef.current?.scrollTo({ y: Math.max(0, cardY.current - headerHeight), animated: true });
  }, [headerHeight]);
  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", scrollCardIntoView);
    return () => sub.remove();
  }, [scrollCardIntoView]);
  const isCodeStep = flow.phase === "code";

  return (
    <View style={{ flex: 1, backgroundColor: HERO_BG }}>
      {layout.heroHeight > 0 ? (
        <>
          <View style={StyleSheet.absoluteFill}>
            {/* Starts below the logo pill, so the pill never covers a face; anchored to the top
                so a capped photo trims the bottom, never the faces. */}
            <Image
              testID="login-hero"
              source={HERO}
              style={{ width, height: layout.heroHeight, marginTop: headerHeight }}
              contentFit="cover"
              contentPosition="top"
              priority="high"
              accessible={false}
            />
          </View>
        </>
      ) : null}
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={{ height: headerHeight }} />
          {/* The form starts where the photo ends (its top overlapping the photo), so there is no
              empty band between them. Spare height goes below the form, inside the sheet. */}
          <View testID="login-space-above-form" style={{ height: layout.spaceAboveForm }} />

          <View
            testID="login-card"
            className="bg-canvas"
            style={[
              styles.sheet,
              layout.floatingCard
                ? [styles.card, { marginBottom: insets.bottom + 24 }]
                : styles.fillToBottom,
            ]}
            onLayout={(event) => {
              cardY.current = event.nativeEvent.layout.y;
              if (Keyboard.isVisible()) scrollCardIntoView();
            }}
          >
            <View
              className="px-6 pt-6"
              style={{ paddingBottom: layout.floatingCard ? 16 : insets.bottom + 12 }}
            >
              <OtpForm
                {...flow}
                phoneExtra={
                  <WhatsAppUpdatesSwitch
                    value={flow.whatsAppUpdates}
                    onValueChange={flow.setWhatsAppUpdates}
                    label={t("auth.whatsappUpdates.label")}
                    hint={t("auth.whatsappUpdates.hint")}
                  />
                }
                canRequest={!flow.isRequesting && flow.resendInSeconds === 0}
                className="max-w-none"
                heading={isCodeStep ? LOGIN_COPY.codeHeading : LOGIN_COPY.heading}
                description={isCodeStep ? undefined : LOGIN_COPY.intro}
                verifyLabel={LOGIN_COPY.verify}
              />

              <Pressable
                cssInterop={false}
                accessibilityRole="link"
                accessibilityLabel={t("screens.partnerHelpdeskContact")}
                onPress={onHelp}
                style={({ pressed }) => ({
                  minHeight: 44,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  columnGap: 6,
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                <HelpCircle size={15} color="#453f37" />
                <Text style={{ fontSize: 13, fontWeight: "600", color: "#453f37" }}>
                  {LOGIN_COPY.help}
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <View
        pointerEvents="none"
        className="flex-row items-center gap-1.5 rounded-full bg-white/90 px-2.5"
        style={{ position: "absolute", top: insets.top + LOGO_TOP_GAP, left: 16, height: LOGO_PILL_HEIGHT }}
      >
        <Image source={LOGO_MARK} style={{ width: 22, height: 22 }} contentFit="contain" accessible={false} />
        <Text className="text-[15px] font-extrabold tracking-tight text-navy-900" accessibilityLabel={t("screens.vSolveHub")}>
          {t("screens.vSolve")}{" "}<Text className="text-[#EA580C]">{t("screens.hub")}</Text>
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    overflow: "hidden",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: "rgba(255, 255, 255, 0.6)",
  },
  // Phones: the sheet runs from under the photo to the bottom of the screen.
  fillToBottom: {
    flexGrow: 1,
  },
  // Tablets and unfolded foldables: a centred card, not a sheet stretched across the screen.
  card: {
    alignSelf: "center",
    width: "100%",
    maxWidth: CARD_MAX_WIDTH,
    borderRadius: 28,
    borderBottomWidth: 1,
    borderColor: "rgba(0, 17, 46, 0.08)",
  },
});
