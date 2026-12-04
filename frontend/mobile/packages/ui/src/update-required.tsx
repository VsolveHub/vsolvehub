import { useState } from "react";
import { Image, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { Button } from "./button";
import { Text } from "./text";
import { COLOR_TOKENS } from "./tokens";

const logoMark = require("./logo-mark.png");

export interface UpdateRequiredLink {
  label: string;
  onPress: () => void;
}

export interface UpdateRequiredScreenProps {
  title: string;
  message: string;
  /** What stays as it was after the update: "Your account, bookings and payments stay as they are." */
  reassurance: string;
  installedLabel: string;
  installedVersion: string;
  newestLabel: string;
  /** Left out of the card when empty. */
  newestVersion: string;
  updateLabel: string;
  /** Opens the store page. Resolves false when no store page could be opened. */
  onUpdate: () => Promise<boolean>;
  /** Shown over the button when `onUpdate` could not open the store. */
  storeUnavailableMessage: string;
  /** Other ways forward, as quiet links under the button: the website, support. */
  links?: readonly UpdateRequiredLink[];
}

function DownloadGlyph() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19.5h14"
        stroke={COLOR_TOKENS.actionText}
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CheckGlyph() {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5 12.5l4.5 4.5L19 7.5"
        stroke={COLOR_TOKENS.successText}
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function VersionRow({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label} ${value}`} className="flex-row items-center justify-between gap-4">
      <Text className="shrink text-sm text-text-secondary">{label}</Text>
      <Text className="text-sm font-bold tabular-nums text-text">{value}</Text>
    </View>
  );
}

/**
 * The screen an outdated build shows in place of the app. Always light, whatever the phone's
 * theme, with the one way forward (the store) pinned at the bottom within thumb reach.
 */
export function UpdateRequiredScreen({
  title,
  message,
  reassurance,
  installedLabel,
  installedVersion,
  newestLabel,
  newestVersion,
  updateLabel,
  onUpdate,
  storeUnavailableMessage,
  links = [],
}: UpdateRequiredScreenProps) {
  const insets = useSafeAreaInsets();
  const [opening, setOpening] = useState(false);
  const [storeUnavailable, setStoreUnavailable] = useState(false);

  const update = async () => {
    setOpening(true);
    try {
      setStoreUnavailable(!(await onUpdate()));
    } finally {
      setOpening(false);
    }
  };

  return (
    <View className="flex-1 bg-surface" style={{ paddingTop: insets.top }}>
      <ScrollView className="flex-1" contentContainerClassName="grow justify-center px-6 py-10">
        <View className="items-center">
          <View>
            <View className="h-24 w-24 items-center justify-center rounded-3xl border border-line bg-surface shadow-sm">
              <Image source={logoMark} style={{ width: 64, height: 64 }} resizeMode="contain" accessibilityIgnoresInvertColors />
            </View>
            <View className="absolute -bottom-2 -right-2 h-9 w-9 items-center justify-center rounded-full border-[3px] border-surface bg-action">
              <DownloadGlyph />
            </View>
          </View>
          <Text accessibilityRole="header" className="mt-7 text-center text-2xl font-extrabold text-text">
            {title}
          </Text>
          <Text className="mt-3 text-center text-base text-text-secondary">{message}</Text>
        </View>

        <View className="mt-8 overflow-hidden rounded-card border border-line bg-canvas">
          <View className="flex-row items-start gap-3 p-4">
            <View className="mt-0.5 h-6 w-6 items-center justify-center rounded-full bg-success-surface">
              <CheckGlyph />
            </View>
            <Text className="flex-1 text-sm font-medium text-text">{reassurance}</Text>
          </View>
          <View className="gap-2 border-t border-line px-4 py-3">
            <VersionRow label={installedLabel} value={installedVersion} />
            {newestVersion ? <VersionRow label={newestLabel} value={newestVersion} /> : null}
          </View>
        </View>
      </ScrollView>

      <View className="gap-1 bg-surface px-6 pt-3" style={{ paddingBottom: Math.max(16, insets.bottom + 8) }}>
        {storeUnavailable ? (
          <View accessibilityRole="alert" accessibilityLiveRegion="polite" className="mb-2 rounded-control border border-warning-line bg-warning-surface px-3 py-2.5">
            <Text className="text-sm font-medium text-warning-text">{storeUnavailableMessage}</Text>
          </View>
        ) : null}
        <Button size="xl" block loading={opening} loadingLabel={updateLabel} onPress={() => void update()}>
          {updateLabel}
        </Button>
        {links.map((link) => (
          <Pressable
            key={link.label}
            accessibilityRole="link"
            onPress={link.onPress}
            className="min-h-touch items-center justify-center rounded-control px-2 active:bg-surface-sunken"
          >
            <Text className="text-center text-sm font-semibold text-text-link">{link.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
