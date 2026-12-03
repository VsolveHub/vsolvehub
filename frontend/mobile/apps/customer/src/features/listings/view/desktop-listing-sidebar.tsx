// Ported from frontend/apps/customer/features/listings/view/listing-sidebar-filters.tsx
import { JOB_SALARY_PRESETS } from "@vsolve/query/native";
import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { Check, RotateCcw } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { ALL_CATEGORIES_TONE, ORDERED_CATEGORY_TONES } from "./desktop-career-tones";

export interface FilterOption {
  value: string;
  label: string;
}

export interface DesktopListingSidebarProps {
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
  workModes: readonly string[];
  workModeOptions: readonly FilterOption[];
  onToggleWorkMode: (mode: string) => void;
  employmentTypes: readonly string[];
  employmentTypeOptions: readonly FilterOption[];
  onToggleEmploymentType: (type: string) => void;
  minSalary?: number;
  onSelectMinSalary: (salary?: number) => void;
  categoryCounts: Record<string, number>;
  totalCount: number;
  onResetAll: () => void;
  hasActiveFilters: boolean;
}

function SidebarCheckbox({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={onToggle}
      className="min-h-8 flex-row items-center gap-2.5 py-0.5 cursor-pointer"
    >
      <View
        className={cn(
          "size-4 items-center justify-center rounded border",
          checked ? "border-navy-900 bg-navy-900" : "border-line-strong bg-surface",
        )}
      >
        {checked ? <Check size={12} color={COLOR_TOKENS.white} strokeWidth={3} /> : null}
      </View>
      <Text className="flex-1 text-sm font-medium text-text-secondary">{label}</Text>
    </Pressable>
  );
}

/** Left sidebar for the desktop Careers browse layout: Job Categories + Filters. */
export function DesktopListingSidebar({
  selectedCategory,
  onSelectCategory,
  workModes,
  workModeOptions,
  onToggleWorkMode,
  employmentTypes,
  employmentTypeOptions,
  onToggleEmploymentType,
  minSalary,
  onSelectMinSalary,
  categoryCounts,
  totalCount,
  onResetAll,
  hasActiveFilters,
}: DesktopListingSidebarProps) {
  const isAllSelected = !selectedCategory || selectedCategory === "all";
  const AllIcon = ALL_CATEGORIES_TONE.icon;

  return (
    <View style={{ width: 272, flexShrink: 0, flexGrow: 0 }} className="gap-4">
      {/* Panel 1: Job Categories */}
      <View className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
        <View className="mb-3 border-b border-line pb-2">
          <Text
            accessibilityRole="header"
            className="text-xs font-extrabold uppercase tracking-wider text-text"
          >
            Job categories
          </Text>
        </View>

        <View className="gap-1">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: isAllSelected }}
            onPress={() => onSelectCategory("")}
            className={cn(
              "flex-row items-center justify-between gap-2.5 rounded-xl border px-2.5 py-2 cursor-pointer",
              isAllSelected
                ? "border-action-line bg-action-surface"
                : "border-transparent hover:bg-canvas",
            )}
          >
            <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
              <View className="size-7 shrink-0 items-center justify-center rounded-lg bg-action-surface">
                <AllIcon size={16} color={ALL_CATEGORIES_TONE.iconColor} />
              </View>
              <Text
                className={cn(
                  "flex-1 text-sm",
                  isAllSelected ? "font-bold text-text" : "font-semibold text-text-secondary",
                )}
              >
                {ALL_CATEGORIES_TONE.label}
              </Text>
            </View>
            <Text
              className={cn(
                "text-xs font-bold tabular-nums",
                isAllSelected ? "text-action-strong" : "text-text-muted",
              )}
            >
              {totalCount}
            </Text>
          </Pressable>

          {ORDERED_CATEGORY_TONES.map((config) => {
            const isSelected = selectedCategory === config.key;
            const count = categoryCounts[config.key] ?? 0;
            const Icon = config.icon;
            return (
              <Pressable
                key={config.key}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                onPress={() => onSelectCategory(isSelected ? "" : config.key)}
                className={cn(
                  "flex-row items-center justify-between gap-2.5 rounded-xl border px-2.5 py-2 cursor-pointer",
                  isSelected
                    ? "border-action-line bg-action-surface"
                    : "border-transparent hover:bg-canvas",
                )}
              >
                <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
                  <View
                    className={cn(
                      "size-7 shrink-0 items-center justify-center rounded-lg border",
                      config.badgeClass,
                    )}
                  >
                    <Icon size={16} color={config.iconColor} />
                  </View>
                  <Text
                    className={cn(
                      "flex-1 text-sm",
                      isSelected ? "font-bold text-text" : "font-semibold text-text-secondary",
                    )}
                  >
                    {config.label}
                  </Text>
                </View>
                <Text
                  className={cn(
                    "text-xs font-bold tabular-nums",
                    isSelected ? "text-action-strong" : "text-text-muted",
                  )}
                >
                  {count}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Panel 2: Filters */}
      <View className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
        <View className="mb-3 flex-row items-center justify-between border-b border-line pb-2">
          <Text
            accessibilityRole="header"
            className="text-xs font-extrabold uppercase tracking-wider text-text"
          >
            Filters
          </Text>
          {hasActiveFilters ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Reset all filters"
              onPress={onResetAll}
              className="flex-row items-center gap-1 cursor-pointer"
            >
              <RotateCcw size={12} color={COLOR_TOKENS.actionStrong} />
              <Text className="text-xs font-bold text-action-strong underline">Reset all</Text>
            </Pressable>
          ) : null}
        </View>

        {/* Work mode */}
        <View className="py-2.5">
          <Text className="mb-2 text-sm font-bold text-text">Work mode</Text>
          <View className="gap-1.5">
            {workModeOptions.map((item) => (
              <SidebarCheckbox
                key={item.value}
                label={item.label}
                checked={workModes.includes(item.value)}
                onToggle={() => onToggleWorkMode(item.value)}
              />
            ))}
          </View>
        </View>

        <View className="my-1 h-px bg-line" />

        {/* Employment type */}
        <View className="py-2.5">
          <Text className="mb-2 text-sm font-bold text-text">Employment type</Text>
          <View className="gap-1.5">
            {employmentTypeOptions.map((item) => (
              <SidebarCheckbox
                key={item.value}
                label={item.label}
                checked={employmentTypes.includes(item.value)}
                onToggle={() => onToggleEmploymentType(item.value)}
              />
            ))}
          </View>
        </View>

        <View className="my-1 h-px bg-line" />

        {/* Pays up to (per month) */}
        <View className="pt-2.5">
          <Text className="mb-2 text-sm font-bold text-text">Pays up to (per month)</Text>
          <View className="flex-row flex-wrap justify-between gap-y-2">
            {JOB_SALARY_PRESETS.map((preset) => {
              const active = minSalary === preset.value;
              return (
                <Pressable
                  key={preset.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => onSelectMinSalary(active ? undefined : preset.value)}
                  style={{ width: "48.5%" }}
                  className={cn(
                    "h-9 items-center justify-center rounded-lg border cursor-pointer",
                    active
                      ? "border-navy-900 bg-navy-900"
                      : "border-line bg-canvas hover:border-navy-900",
                  )}
                >
                  <Text
                    className={cn(
                      "text-xs font-bold",
                      active ? "text-white" : "text-text-secondary",
                    )}
                  >
                    {preset.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
}
