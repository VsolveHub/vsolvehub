// Ported from frontend/apps/customer/features/crew/view/event-icons.tsx
import type { ReactNode } from "react";
import Svg, { Circle, Path } from "react-native-svg";

/**
 * Line drawings for event occasions and crew roles, at the web's 32-unit grid and 1.8 stroke.
 * The web draws them in `currentColor`; here the colour is passed in, from the same tokens.
 */
interface IconProps {
  code: string;
  /** Pixel size; the web's `size-7` is 28 and `size-6` is 24. */
  size?: number;
  color: string;
}

function Glyph({ size, color, children }: { size: number; color: string; children: ReactNode }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke={color}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </Svg>
  );
}

export function EventTypeIcon({ code, size = 28, color }: IconProps) {
  switch (code) {
    case "wedding":
      // Two rings.
      return (
        <Glyph size={size} color={color}>
          <Circle cx="12" cy="18" r="7" />
          <Circle cx="20" cy="18" r="7" />
          <Path d="m12 11 2-4h4l2 4" />
        </Glyph>
      );
    case "corporate":
      // An office block with a door.
      return (
        <Glyph size={size} color={color}>
          <Path d="M7 27V7h18v20M7 27h18M11 11h3M18 11h3M11 15h3M18 15h3M11 19h3M18 19h3M14 27v-5h4v5" />
        </Glyph>
      );
    case "birthday":
      // A cake with one candle.
      return (
        <Glyph size={size} color={color}>
          <Path d="M6 27h20M8 27v-9h16v9M8 22c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2M16 18v-5M16 9v2M15 7a1.2 1.2 0 1 0 2 0c0-1-1-2-1-2s-1 1-1 2Z" />
        </Glyph>
      );
    case "house-function":
      // A diya.
      return (
        <Glyph size={size} color={color}>
          <Path d="M6 20h20c0 4-4 7-10 7S6 24 6 20ZM16 16c-2-2-2-5 0-7 2 2 2 5 0 7ZM10 20c1-2 3-3 6-3s5 1 6 3" />
        </Glyph>
      );
    default:
      // A pen on a line: "tell us".
      return (
        <Glyph size={size} color={color}>
          <Path d="M6 26h20M9 21l12-12 3 3-12 12H9v-3Z" />
        </Glyph>
      );
  }
}

export function RoleIcon({ code, size = 24, color }: IconProps) {
  switch (code) {
    case "waiter_count":
      // A cloche on a tray.
      return (
        <Glyph size={size} color={color}>
          <Path d="M5 22h22M7 22a9 9 0 0 1 18 0M16 11v2M15 10h2" />
        </Glyph>
      );
    case "bar_staff_count":
      // A tall glass with a straw.
      return (
        <Glyph size={size} color={color}>
          <Path d="M11 8h10l-1.5 17h-7L11 8ZM12 14h8M17 8l3-4" />
        </Glyph>
      );
    case "hostess_count":
      // A hand with a welcome mark.
      return (
        <Glyph size={size} color={color}>
          <Path d="M16 27c-5 0-8-3-8-8v-6l4 2v-4l4 2V9l4 2v8" />
          <Path d="M20 19c2-1 4 0 4 2 0 3-3 6-8 6" />
        </Glyph>
      );
    case "kitchen_helper_count":
      // A pan.
      return (
        <Glyph size={size} color={color}>
          <Path d="M6 18h14a6 6 0 0 1-12 0M20 18h6M10 12c0-2 2-2 2-4M14 12c0-2 2-2 2-4" />
        </Glyph>
      );
    case "cleanup_count":
      // A broom.
      return (
        <Glyph size={size} color={color}>
          <Path d="M20 5 12 17M12 17l-5 3 2 6 6-2 2-5-5-2Z" />
        </Glyph>
      );
    case "setup_count":
      // A stacked chair and a box.
      return (
        <Glyph size={size} color={color}>
          <Path d="M6 27V17h10v10M6 21h10M18 27V13h8v14M18 18h8" />
        </Glyph>
      );
    default:
      return (
        <Glyph size={size} color={color}>
          <Path d="M16 15a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM8 27v-2a6 6 0 0 1 16 0v2" />
        </Glyph>
      );
  }
}
