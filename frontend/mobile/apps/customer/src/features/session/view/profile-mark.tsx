// Ported from frontend/apps/customer/features/session/view/profile-mark.tsx
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

/** The signed-in customer's initials, or a person outline until they have given a name. */
export function ProfileMark({ initials, size }: { initials: string | null; size: number }) {
  return (
    <View
      className="items-center justify-center rounded-full border border-action-line bg-selected-surface"
      style={{ width: size, height: size }}
    >
      {initials ? (
        <Text maxFontSizeMultiplier={1} className="text-xs font-extrabold text-info-text">
          {initials}
        </Text>
      ) : (
        <Svg
          viewBox="0 0 24 24"
          width={size / 2}
          height={size / 2}
          fill="none"
          stroke={COLOR_TOKENS.textLink}
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <Circle cx={12} cy={8.5} r={3.6} />
          <Path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
        </Svg>
      )}
    </View>
  );
}
