// Ported from frontend/apps/customer/features/listings/view/career-tones.ts
import { JOB_CATEGORIES, jobCategoryKey, type JobCategoryKey } from "@vsolve/query/native";
import { COLOR_TOKENS } from "@vsolve/mobile-ui";
import {
  Activity,
  Calculator,
  Code,
  HardHat,
  LayoutGrid,
  Store,
  Truck,
  type LucideIcon,
} from "lucide-react-native";

export interface CategoryToneConfig {
  key: JobCategoryKey;
  label: string;
  icon: LucideIcon;
  badgeClass: string;
  letterClass: string;
  iconColor: string;
}

export const CATEGORY_TONE_CONFIGS: Record<JobCategoryKey, CategoryToneConfig> = {
  it: {
    key: "it",
    label: "IT & Software",
    icon: Code,
    badgeClass: "bg-info-surface border-info-line",
    letterClass: "text-info-text",
    iconColor: COLOR_TOKENS.infoText,
  },
  finance: {
    key: "finance",
    label: "Accounts & Finance",
    icon: Calculator,
    badgeClass: "bg-success-surface border-success-line",
    letterClass: "text-success-text",
    iconColor: COLOR_TOKENS.successText,
  },
  healthcare: {
    key: "healthcare",
    label: "Healthcare",
    icon: Activity,
    badgeClass: "bg-danger-surface border-danger-line",
    letterClass: "text-danger-text",
    iconColor: COLOR_TOKENS.dangerText,
  },
  retail: {
    key: "retail",
    label: "Retail & Shop Staff",
    icon: Store,
    badgeClass: "bg-warning-surface border-warning-line",
    letterClass: "text-warning-text",
    iconColor: COLOR_TOKENS.warningText,
  },
  logistics: {
    key: "logistics",
    label: "Logistics",
    icon: Truck,
    badgeClass: "bg-selected-surface border-selected-line",
    letterClass: "text-selected",
    iconColor: COLOR_TOKENS.info,
  },
  construction: {
    key: "construction",
    label: "Construction",
    icon: HardHat,
    badgeClass: "bg-surface-sunken border-line",
    letterClass: "text-text",
    iconColor: COLOR_TOKENS.text,
  },
};

export const ORDERED_CATEGORY_TONES: CategoryToneConfig[] = JOB_CATEGORIES.map(
  (category) => CATEGORY_TONE_CONFIGS[category.key],
);

export const ALL_CATEGORIES_TONE = {
  key: "all",
  label: "All jobs",
  icon: LayoutGrid,
  badgeClass: "bg-action-surface",
  iconColor: COLOR_TOKENS.actionStrong,
} as const;

/** Which category a job belongs to is decided by the rule shared with the website. */
export function resolveCategoryTone(category?: string, title?: string): CategoryToneConfig {
  return CATEGORY_TONE_CONFIGS[jobCategoryKey(category, title)];
}
