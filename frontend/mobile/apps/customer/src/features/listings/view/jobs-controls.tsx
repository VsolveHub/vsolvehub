// Ported from frontend/apps/customer/features/listings/view/phone-jobs-controls.tsx
import {
  JOB_CATEGORIES,
  JOB_SALARY_PRESETS,
  JOB_SORT_OPTIONS,
  NO_JOB_FILTERS,
  activeJobFilterCount,
  toggleJobFilter,
  type JobFilters,
} from "@vsolve/query/native";
import { cn, COLOR_TOKENS, FluidTextInput, MAX_FONT_SCALE, Sheet, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  FileText,
  Filter,
  MapPin,
  Search,
} from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";

import { useVoiceInput, voicePlaceholder, VoiceMessage, VoiceMicButton } from "@/features/voice";

type Option = { value: string; label: string };

export interface JobsControlsProps {
  query: string;
  onQueryChange: (query: string) => void;
  location: string;
  cities: readonly string[];
  onLocationChange: (location: string) => void;
  category: string;
  onCategoryChange: (category: string) => void;
  sort: string;
  onSortChange: (sort: string) => void;
  filters: JobFilters;
  workModeOptions: readonly Option[];
  employmentTypeOptions: readonly Option[];
  onFiltersChange: (filters: JobFilters) => void;
  /** How many jobs the draft filters would show; `null` while unknown. */
  draftCount: number | null;
  onDraftChange: (draft: JobFilters | null) => void;
  savedCount: number;
  savedOnly: boolean;
  onToggleSavedOnly: () => void;
  applicationsCount: number;
}

/** From 700px the bottom sheets float as a card in the middle, as on the website. */
const FLOATING_SHEET = "mb-6 w-[520px] self-center rounded-3xl";

const OUTLINE =
  "min-h-11 flex-row items-center gap-1.5 rounded-xl border border-line bg-surface px-3 active:bg-canvas";

function CountBadge({ count, className }: { count: number; className?: string }) {
  return (
    <View
      className={cn(
        "min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-action px-1",
        className,
      )}
    >
      <Text className="text-xs font-extrabold text-action-text">{count}</Text>
    </View>
  );
}

function ChoiceList({
  options,
  value,
  onPick,
}: {
  options: readonly Option[];
  value: string;
  onPick: (value: string) => void;
}) {
  return (
    <View>
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onPick(option.value)}
            className={cn(
              "min-h-12 flex-row items-center justify-between rounded-xl px-3",
              selected && "bg-canvas",
            )}
          >
            <Text
              className={cn(
                "text-sm",
                selected ? "font-extrabold text-action-strong" : "font-semibold text-text",
              )}
            >
              {option.label}
            </Text>
            {selected ? <Check size={16} color={COLOR_TOKENS.actionStrong} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function PillGroup({
  title,
  options,
  isSelected,
  onPress,
}: {
  title: string;
  options: readonly Option[];
  isSelected: (value: string) => boolean;
  onPress: (value: string) => void;
}) {
  return (
    <View className="gap-2">
      <Text className="text-sm font-bold text-text">{title}</Text>
      <View className="flex-row flex-wrap gap-2">
        {options.map((option) => {
          const selected = isSelected(option.value);
          return (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onPress(option.value)}
              className={cn(
                "min-h-11 justify-center rounded-full border px-3.5",
                selected ? "border-navy-900 bg-navy-900" : "border-line bg-surface",
              )}
            >
              <Text className={cn("text-sm font-semibold", selected ? "text-white" : "text-text")}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function JobsControls(props: JobsControlsProps) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  // Small phones keep "Find jobs", Saved and My Applications on one row.
  const compact = width < 380;
  const sheetClass = width >= 700 ? FLOATING_SHEET : undefined;
  const [sheet, setSheet] = useState<"location" | "sort" | "filters" | null>(null);
  const [draft, setDraft] = useState<JobFilters>(props.filters);

  // Typing searches after a short pause, so each keystroke is not a request.
  const [text, setText] = useState(props.query);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // A search changed from outside (Reset) replaces what is typed; our own does not.
  const [seenQuery, setSeenQuery] = useState(props.query);
  if (props.query !== seenQuery) {
    setSeenQuery(props.query);
    if (text.trim() !== props.query) setText(props.query);
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  const type = (value: string) => {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => props.onQueryChange(value.trim()), 300);
  };
  // Speech shows as it is heard; the finished words search straight away.
  const voice = useVoiceInput({
    onPartial: setText,
    onFinal: (value) => {
      clearTimeout(timer.current);
      setText(value);
      props.onQueryChange(value.trim());
    },
  });

  const close = () => {
    setSheet(null);
    props.onDraftChange(null);
  };
  const edit = (next: JobFilters) => {
    setDraft(next);
    props.onDraftChange(next);
  };

  const activeCount = activeJobFilterCount(props.filters);
  const sortLabel =
    JOB_SORT_OPTIONS.find((option) => option.value === props.sort)?.label ??
    JOB_SORT_OPTIONS[0].label;
  const chips = [
    { value: "", label: "All jobs" },
    ...JOB_CATEGORIES.map((row) => ({ value: row.key as string, label: row.label })),
  ];

  return (
    <View className="gap-3">
      <View className="-mb-1 flex-row items-center justify-between gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.push("/"))}
          className="min-h-11 flex-row items-center gap-1 pr-2 active:opacity-70"
        >
          <ChevronLeft size={18} color={COLOR_TOKENS.text} />
          <Text className="text-sm font-bold text-text">Back</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Location: ${props.location || "All locations"}`}
          onPress={() => setSheet("location")}
          className="min-h-9 shrink flex-row items-center gap-1.5 rounded-full border border-line bg-surface px-3 active:bg-canvas"
        >
          <MapPin size={14} color={COLOR_TOKENS.actionStrong} />
          <Text className="shrink text-xs font-bold text-text">
            {props.location || "All locations"}
          </Text>
          <ChevronDown size={14} color={COLOR_TOKENS.text} />
        </Pressable>
      </View>

      <View className="flex-row flex-wrap items-center justify-between gap-1.5">
        <Text
          accessibilityRole="header"
          className={cn("font-extrabold text-text", compact ? "text-xl" : "text-2xl")}
        >
          Find jobs
        </Text>
        {/* Signed out too: saved jobs are on the device, and My Applications asks to log in. */}
        <View className="flex-row items-center gap-1.5">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: props.savedOnly }}
            accessibilityLabel={`Saved jobs (${props.savedCount})`}
            onPress={props.onToggleSavedOnly}
            hitSlop={compact ? { left: 2, right: 2 } : 0}
            className={cn(
              "items-center justify-center rounded-xl border bg-surface",
              compact ? "h-11 w-10" : "size-11",
              props.savedOnly ? "border-action" : "border-line",
            )}
          >
            <Bookmark
              size={18}
              color={COLOR_TOKENS.text}
              fill={props.savedOnly ? COLOR_TOKENS.text : "transparent"}
            />
            {props.savedCount > 0 ? (
              <CountBadge count={props.savedCount} className="absolute -right-1.5 -top-1.5" />
            ) : null}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="My Applications"
            onPress={() => router.push("/listings/my-applications" as never)}
            className={cn(OUTLINE, compact && "px-2.5")}
          >
            <FileText size={16} color={COLOR_TOKENS.text} />
            <Text className={cn("font-bold text-text", compact ? "text-xs" : "text-sm")}>
              My Applications
            </Text>
            {props.applicationsCount > 0 ? (
              <CountBadge count={props.applicationsCount} />
            ) : null}
          </Pressable>
        </View>
      </View>

      <View>
        <View className="min-h-[50px] flex-row items-center gap-2.5 rounded-2xl border border-line bg-surface pl-3.5 pr-2">
          <Search size={18} color={COLOR_TOKENS.textMuted} />
          <FluidTextInput
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            value={text}
            onChangeText={type}
            placeholder={voicePlaceholder(voice.listening, "Job title or skill", "electrician")}
            placeholderTextColor={COLOR_TOKENS.textMuted}
            accessibilityLabel="Search jobs"
            returnKeyType="search"
            className="flex-1 p-0 text-base text-text"
          />
          <VoiceMicButton voice={voice} />
        </View>
        <VoiceMessage voice={voice} className="px-1" />
      </View>

      <View className="flex-row gap-2.5">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Filters"
          onPress={() => {
            edit(props.filters);
            setSheet("filters");
          }}
          className={cn(OUTLINE, "flex-1 justify-between")}
        >
          <View className="flex-row items-center gap-2">
            <Filter size={16} color={COLOR_TOKENS.text} />
            <Text className="text-sm font-bold text-text">Filters</Text>
          </View>
          {activeCount > 0 ? <CountBadge count={activeCount} /> : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Sort by: ${sortLabel}`}
          onPress={() => setSheet("sort")}
          className={cn(OUTLINE, "flex-1 justify-between")}
        >
          <Text className="shrink text-sm font-bold text-text">{sortLabel}</Text>
          <ChevronDown size={16} color={COLOR_TOKENS.text} />
        </Pressable>
      </View>

      <View className="-mx-4">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2 px-4"
        >
          {chips.map((chip) => {
            const selected = props.category === chip.value;
            return (
              <Pressable
                key={chip.value}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => props.onCategoryChange(chip.value)}
                className={cn(
                  "min-h-10 justify-center rounded-full px-4",
                  selected ? "bg-navy-900" : "bg-surface-sunken",
                )}
              >
                <Text
                  className={cn(
                    "text-sm",
                    selected ? "font-bold text-white" : "font-semibold text-text",
                  )}
                >
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <Sheet
        className={sheetClass}
        open={sheet === "location"}
        onOpenChange={(open) => !open && close()}
        title="Choose location"
      >
        <ChoiceList
          value={props.location}
          options={[
            { value: "", label: "All locations" },
            ...props.cities.map((city) => ({ value: city, label: city })),
          ]}
          onPick={(value) => {
            props.onLocationChange(value);
            close();
          }}
        />
      </Sheet>

      <Sheet
        className={sheetClass}
        open={sheet === "sort"}
        onOpenChange={(open) => !open && close()}
        title="Sort by"
      >
        <ChoiceList
          value={props.sort}
          options={JOB_SORT_OPTIONS}
          onPick={(value) => {
            props.onSortChange(value);
            close();
          }}
        />
      </Sheet>

      <Sheet
        className={sheetClass}
        open={sheet === "filters"}
        onOpenChange={(open) => !open && close()}
        title="Filters"
        footer={
          <View className="flex-row gap-2.5">
            <Pressable
              accessibilityRole="button"
              onPress={() => edit(NO_JOB_FILTERS)}
              className={cn(OUTLINE, "flex-1 justify-center")}
            >
              <Text className="text-sm font-bold text-text">Reset</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                props.onFiltersChange(draft);
                close();
              }}
              className="min-h-11 flex-1 items-center justify-center rounded-xl bg-action active:bg-action-active"
            >
              <Text className="text-sm font-extrabold text-action-text">
                {props.draftCount === null
                  ? "Show jobs"
                  : `Show ${props.draftCount} ${props.draftCount === 1 ? "job" : "jobs"}`}
              </Text>
            </Pressable>
          </View>
        }
      >
        <View className="gap-4 py-1">
          <PillGroup
            title="Work mode"
            options={props.workModeOptions}
            isSelected={(value) => draft.workModes.includes(value)}
            onPress={(value) =>
              edit({ ...draft, workModes: toggleJobFilter(draft.workModes, value) })
            }
          />
          <PillGroup
            title="Employment type"
            options={props.employmentTypeOptions}
            isSelected={(value) => draft.employmentTypes.includes(value)}
            onPress={(value) =>
              edit({ ...draft, employmentTypes: toggleJobFilter(draft.employmentTypes, value) })
            }
          />
          <PillGroup
            title="Pays up to (per month)"
            options={JOB_SALARY_PRESETS.map((preset) => ({
              value: String(preset.value),
              label: preset.label,
            }))}
            isSelected={(value) => draft.minSalary === Number(value)}
            onPress={(value) =>
              edit({
                ...draft,
                minSalary: draft.minSalary === Number(value) ? undefined : Number(value),
              })
            }
          />
        </View>
      </Sheet>
    </View>
  );
}
