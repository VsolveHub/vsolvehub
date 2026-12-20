// Ported from frontend/apps/customer/features/catalog/tool-icons.tsx
import type { ComponentType, ReactNode } from "react";
import {
  Cable,
  CalendarClock,
  Camera,
  Car,
  CircleCheck,
  Drill,
  Droplets,
  FileText,
  Flame,
  Flashlight,
  Gauge,
  Hammer,
  HardDrive,
  HardHat,
  KeyRound,
  Laptop,
  Lightbulb,
  ListChecks,
  MapPin,
  Move,
  Package,
  PaintRoller,
  Paintbrush,
  PawPrint,
  PlugZap,
  Ruler,
  Scissors,
  Shirt,
  Smartphone,
  Sparkles,
  SprayCan,
  Stethoscope,
  Thermometer,
  Users,
  Wifi,
  Wind,
  Wrench,
} from "lucide-react-native";
import { View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";

/**
 * An icon for a tool or a "keep ready" item, picked by keyword from its label.
 *
 * The labels are free text Operations type ("screwdriver set", "Ladder or stool"), so this is a
 * keyword match, not a lookup: the first rule with a keyword in the label wins, and a label nothing
 * matches gets the caller's fallback (the wrench for tools, a tick for keep-ready items). The label
 * underneath is always the real text, so a loose match only ever costs a less specific picture.
 *
 * A keyword matches a whole word or its plural ("towel" matches "towels", "box" matches "boxes"),
 * never the inside of a longer word: "lamp" is not in "clamp", "cord" is not in "records", "car" is
 * not in "card". A keyword ending in `*` matches any word it starts ("clear*" finds "cleared").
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
  | "thermometer"
  | "stethoscope"
  | "paw-print"
  | "flame"
  | "scissors"
  | "sparkles"
  | "wind"
  | "paint-roller"
  | "paintbrush"
  | "ruler"
  | "cable"
  | "flashlight"
  | "camera"
  | "hard-hat"
  | "spray-can"
  | "shirt"
  | "smartphone"
  | "wifi"
  | "key"
  | "car"
  | "file-text"
  | "list-checks"
  | "calendar-clock"
  | "users"
  | "plug-zap"
  | "droplets"
  | "gauge"
  | "move"
  | "package"
  | "laptop"
  | "hard-drive"
  | "map-pin"
  | "lightbulb"
  | "wrench"
  | "circle-check";

/**
 * Ordered: a more specific word must come before a word that commonly appears beside it
 * ("multimeter" before "meter", "drill" before "power", "roller" before "paint", "pet" before
 * "dryer", "move" before "unit" so "Outdoor unit access" is about access).
 */
const RULES: readonly (readonly [ToolIconKey, readonly string[]])[] = [
  ["ladder", ["ladder", "stool", "step"]],
  ["screwdriver", ["screwdriver"]],
  ["multimeter", ["multimeter", "multi meter"]],
  ["tester", ["tester", "testing pen", "line tester"]],
  ["drill", ["drill"]],
  ["hammer", ["hammer", "mallet", "chisel"]],
  ["thermometer", ["thermometer"]],
  ["stethoscope", ["stethoscope", "medical", "medicine", "vet", "doctor", "vaccin*", "allerg*"]],
  ["paw-print", ["pet", "leash", "treats", "poop", "clicker", "groom*"]],
  ["flame", ["heat*", "flat iron", "stove"]],
  ["scissors", ["scissor", "cutter", "blade", "knife", "shears", "trimmer", "clipper", "saw"]],
  [
    "sparkles",
    [
      "facial",
      "makeup",
      "skin",
      "peel",
      "branded",
      "styling",
      "wax",
      "polish*",
      "mehendi",
      "manicure",
      "pedicure",
      "nail",
      "airbrush",
      "hair extension",
      "massage",
      "spatula",
      "thread",
      "tweezer",
      "spa",
      "pad",
      "cosmetic",
    ],
  ],
  ["wind", ["dryer", "blower", "vacuum", "fogging", "steamer"]],
  ["paint-roller", ["roller"]],
  ["paintbrush", ["brush", "paint", "putty", "sponge"]],
  ["ruler", ["tape", "measur*", "ruler", "level", "size", "sq ft", "depth"]],
  ["cable", ["wire", "cable", "cord"]],
  ["flashlight", ["torch", "flashlight", "work light", "lamp", "light*", "well-lit"]],
  ["camera", ["camera", "photo", "video", "dvr", "nvr"]],
  ["hard-hat", ["helmet", "safety", "glove", "goggle", "mask", "harness"]],
  [
    "spray-can",
    [
      "spray*",
      "chemical",
      "cleaner",
      "cleaning",
      "sanitis*",
      "sanitiz*",
      "disinfect*",
      "disposable",
      "microfibre",
      "degreas*",
      "detergent",
      "lubricant",
      "scrub*",
      "shampoo",
    ],
  ],
  ["shirt", ["cape", "towel", "cloth", "clothes", "outfit", "t-shirt", "apron", "dress", "iron*", "jewellery"]],
  ["smartphone", ["phone", "mobile", "smartphone", "contact"]],
  ["wifi", ["wifi", "router", "network", "internet", "isp"]],
  ["key", ["key", "lock", "password", "login", "code"]],
  ["car", ["car", "vehicle", "parking", "tanker"]],
  [
    "file-text",
    [
      "paper",
      "document",
      "proof",
      "card",
      "bill",
      "receipt",
      "record",
      "report",
      "plan",
      "drawing",
      "agreement",
      "permission",
      "manual",
      "catalogue",
      "spec",
      "boq",
      "brief",
      "rules",
      "order",
    ],
  ],
  [
    "list-checks",
    [
      "list",
      "duties",
      "jobs",
      "points",
      "items",
      "issues",
      "inventory",
      "menu",
      "names",
      "roles",
      "noted",
      "must-have",
      "song",
      "script",
      "caption",
      "text",
    ],
  ],
  ["calendar-clock", ["date", "timing", "timeline", "schedule", "duration", "shift", "routine"]],
  ["users", ["guest", "staff", "kids", "people", "crew"]],
  ["plug-zap", ["power", "plug", "socket", "extension", "electric*", "battery", "mcb", "generator"]],
  [
    "droplets",
    [
      "water*",
      "bucket",
      "tap",
      "washed",
      "hose",
      "jet*",
      "pump",
      "pool",
      "drain*",
      "tank",
      "sink",
      "plunger",
      "squeegee",
      "bath*",
      "valve",
      "skimmer",
    ],
  ],
  ["gauge", ["gauge", "pressure", "meter", "detector"]],
  ["move", ["clear*", "space", "area", "access", "furniture", "mov*"]],
  [
    "package",
    [
      "bought",
      "part",
      "unit",
      "box",
      "supplies",
      "valuables",
      "material",
      "groceries",
      "packed",
      "products",
      "fittings",
      "stand",
    ],
  ],
  ["laptop", ["laptop", "computer", "software", "printer", "device"]],
  ["hard-drive", ["usb", "hard drive", "data"]],
  ["map-pin", ["venue", "address", "location", "site", "route", "place", "spot"]],
  ["lightbulb", ["idea", "theme", "style", "reference"]],
  ["wrench", ["spanner", "wrench", "plier", "tool"]],
];

// The label is lower-cased before matching, and plain ASCII classes run the same on the web and in
// the app's Hermes engine.
const LETTER_OR_DIGIT = /[a-z0-9]/;
/** After a whole-word keyword: an optional plural ending, then no further letter or digit. */
const WORD_END = /^(?:e?s)?(?![a-z0-9])/;

/** Whether `keyword` appears in `text` as a word (or its plural), or as a word start for `x*`. */
function hasKeyword(text: string, keyword: string): boolean {
  const prefix = keyword.endsWith("*");
  const word = prefix ? keyword.slice(0, -1) : keyword;
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    const startsWord = at === 0 || !LETTER_OR_DIGIT.test(text.charAt(at - 1));
    if (startsWord && (prefix || WORD_END.test(text.slice(at + word.length)))) return true;
  }
  return false;
}

export function toolIconKey(label: string, fallback: ToolIconKey = "wrench"): ToolIconKey {
  const text = label.toLocaleLowerCase();
  for (const [key, keywords] of RULES) {
    if (keywords.some((keyword) => hasKeyword(text, keyword))) return key;
  }
  return fallback;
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
  thermometer: Thermometer,
  stethoscope: Stethoscope,
  "paw-print": PawPrint,
  flame: Flame,
  sparkles: Sparkles,
  wind: Wind,
  shirt: Shirt,
  smartphone: Smartphone,
  wifi: Wifi,
  key: KeyRound,
  car: Car,
  "file-text": FileText,
  "list-checks": ListChecks,
  "calendar-clock": CalendarClock,
  users: Users,
  package: Package,
  laptop: Laptop,
  "hard-drive": HardDrive,
  "map-pin": MapPin,
  lightbulb: Lightbulb,
  "circle-check": CircleCheck,
};

/** The icon for a label. Decorative: the label beside it is the accessible text. */
export function ToolIcon({
  label,
  size,
  color,
  fallback = "wrench",
}: {
  label: string;
  /** The icon when no keyword matches: the wrench for tools, a tick for keep-ready items. */
  fallback?: ToolIconKey;
} & IconProps) {
  const key = toolIconKey(label, fallback);
  const Icon = ICONS[key];
  return (
    <View testID={`tool-icon-${key}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Icon size={size} color={color} />
    </View>
  );
}
