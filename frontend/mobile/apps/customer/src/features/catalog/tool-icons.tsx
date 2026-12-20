// Ported from frontend/apps/customer/features/catalog/tool-icons.tsx
import type { ComponentType, ReactNode } from "react";
import {
  Cable,
  Camera,
  Drill,
  Droplets,
  Flashlight,
  Gauge,
  Hammer,
  HardHat,
  Move,
  PaintRoller,
  Paintbrush,
  PlugZap,
  Ruler,
  Scissors,
  SprayCan,
  Wrench,
} from "lucide-react-native";
import { View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";

/**
 * An icon for a tool or a "keep ready" item, picked by keyword from its label.
 *
 * The labels are free text Operations type ("screwdriver set", "Ladder or stool"), so this is a
 * keyword match, not a lookup: the first rule whose keyword appears in the label wins, and a label
 * nothing matches gets the wrench. The label underneath is always the real text, so a loose match
 * only ever costs a less specific picture.
 *
 * `lucide-react-native` has no ladder, screwdriver, multimeter or tester, so those four are drawn
 * below with `react-native-svg` in the same 24px, 2px-stroke line style as the website's.
 */

export type ToolIconKey =
  | "ladder"
  | "screwdriver"
  | "multimeter"
  | "tester"
  | "drill"
  | "hammer"
  | "paint-roller"
  | "paintbrush"
  | "ruler"
  | "scissors"
  | "cable"
  | "flashlight"
  | "camera"
  | "hard-hat"
  | "spray-can"
  | "droplets"
  | "gauge"
  | "move"
  | "plug-zap"
  | "wrench";

/**
 * Ordered: a more specific word must come before a word it contains or that commonly appears
 * beside it ("multimeter" before "meter", "drill" before "power", "roller" before "paint").
 */
const RULES: readonly (readonly [ToolIconKey, readonly string[]])[] = [
  ["ladder", ["ladder", "stool", "step"]],
  ["screwdriver", ["screwdriver"]],
  ["multimeter", ["multimeter", "multi meter"]],
  ["tester", ["tester", "testing pen", "line tester"]],
  ["drill", ["drill"]],
  ["hammer", ["hammer", "mallet"]],
  ["paint-roller", ["roller"]],
  ["paintbrush", ["brush", "paint", "putty"]],
  ["ruler", ["tape", "measur", "ruler", "level"]],
  ["scissors", ["scissor", "cutter", "blade", "knife"]],
  ["cable", ["wire", "cable", "cord"]],
  ["flashlight", ["torch", "flashlight", "work light", "lamp"]],
  ["camera", ["camera", "photo"]],
  ["hard-hat", ["helmet", "safety", "glove", "goggle", "mask"]],
  ["spray-can", ["spray", "chemical", "cleaner", "cleaning"]],
  ["droplets", ["water", "bucket", "tap"]],
  ["gauge", ["gauge", "pressure", "meter"]],
  ["move", ["clear", "space", "area", "access", "furniture", "move"]],
  ["plug-zap", ["power", "plug", "socket", "extension", "electric"]],
  ["wrench", ["spanner", "wrench", "plier", "tool"]],
];

export function toolIconKey(label: string): ToolIconKey {
  const text = label.toLocaleLowerCase();
  for (const [key, keywords] of RULES) {
    if (keywords.some((keyword) => text.includes(keyword))) return key;
  }
  return "wrench";
}

/** "screwdriver set" → "Screwdriver set". The rest of the label is left as Operations wrote it. */
export function toolLabel(label: string): string {
  const text = label.trim();
  return text === "" ? text : text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

type IconProps = { size: number; color: string };

function LineIcon({ size, color, children }: IconProps & { children: ReactNode }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </Svg>
  );
}

function LadderIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <Path d="M8 2v20" />
      <Path d="M16 2v20" />
      <Path d="M8 6h8" />
      <Path d="M8 11h8" />
      <Path d="M8 16h8" />
    </LineIcon>
  );
}

function ScrewdriverIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <Path d="m13.5 7.5 4-4 3 3-4 4z" />
      <Path d="M15 9 5 19" />
      <Path d="m3 21 2-2" />
    </LineIcon>
  );
}

function MultimeterIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <Rect x="5" y="2" width="14" height="20" rx="2" />
      <Rect x="8" y="5" width="8" height="5" rx="1" />
      <Circle cx="12" cy="15.5" r="2.5" />
    </LineIcon>
  );
}

function TesterIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <Path d="M10 2h4v11l-2 4-2-4z" />
      <Path d="M12 17v5" />
      <Path d="m12.5 5-1.5 3h2l-1.5 3" />
    </LineIcon>
  );
}

const ICONS: Record<ToolIconKey, ComponentType<IconProps>> = {
  ladder: LadderIcon,
  screwdriver: ScrewdriverIcon,
  multimeter: MultimeterIcon,
  tester: TesterIcon,
  drill: Drill,
  hammer: Hammer,
  "paint-roller": PaintRoller,
  paintbrush: Paintbrush,
  ruler: Ruler,
  scissors: Scissors,
  cable: Cable,
  flashlight: Flashlight,
  camera: Camera,
  "hard-hat": HardHat,
  "spray-can": SprayCan,
  droplets: Droplets,
  gauge: Gauge,
  move: Move,
  "plug-zap": PlugZap,
  wrench: Wrench,
};

/** The icon for a label. Decorative: the label beside it is the accessible text. */
export function ToolIcon({ label, size, color }: { label: string } & IconProps) {
  const key = toolIconKey(label);
  const Icon = ICONS[key];
  return (
    <View testID={`tool-icon-${key}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Icon size={size} color={color} />
    </View>
  );
}
