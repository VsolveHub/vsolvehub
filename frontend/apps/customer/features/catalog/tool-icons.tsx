import type { ComponentType, SVGProps } from "react";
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
} from "lucide-react";

/**
 * An icon for a tool or a "keep ready" item, picked by keyword from its label.
 *
 * The labels are free text Operations type ("screwdriver set", "Ladder or stool"), so this is a
 * keyword match, not a lookup: the first rule whose keyword appears in the label wins, and a label
 * nothing matches gets the wrench. The label underneath is always the real text, so a loose match
 * only ever costs a less specific picture.
 *
 * `lucide-react` has no ladder, screwdriver, multimeter or tester, so those four are drawn below
 * in the same 24px, 2px-stroke line style.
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

type IconProps = SVGProps<SVGSVGElement> & { className?: string };

function LineIcon({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  );
}

function LadderIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M8 2v20" />
      <path d="M16 2v20" />
      <path d="M8 6h8" />
      <path d="M8 11h8" />
      <path d="M8 16h8" />
    </LineIcon>
  );
}

function ScrewdriverIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="m13.5 7.5 4-4 3 3-4 4z" />
      <path d="M15 9 5 19" />
      <path d="m3 21 2-2" />
    </LineIcon>
  );
}

function MultimeterIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="5" y="2" width="14" height="20" rx="2" />
      <rect x="8" y="5" width="8" height="5" rx="1" />
      <circle cx="12" cy="15.5" r="2.5" />
    </LineIcon>
  );
}

function TesterIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M10 2h4v11l-2 4-2-4z" />
      <path d="M12 17v5" />
      <path d="m12.5 5-1.5 3h2l-1.5 3" />
    </LineIcon>
  );
}

type IconComponent = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

const ICONS: Record<ToolIconKey, IconComponent> = {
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
export function ToolIcon({ label, className }: { label: string; className?: string }) {
  const key = toolIconKey(label);
  const Icon = ICONS[key];
  return <Icon className={className} aria-hidden data-tool-icon={key} />;
}
