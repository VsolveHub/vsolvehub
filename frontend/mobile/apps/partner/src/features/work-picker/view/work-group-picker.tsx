// Ported from frontend/apps/partner/features/work-picker/view/work-group-picker.tsx
import { Badge, Button, COLOR_TOKENS, Input, Sheet, Text, cn, useT } from "@vsolve/mobile-ui";
import {
  WORK_KINDS,
  fieldsWithWork,
  isGroupPicked,
  pickSummary,
  pickedGroupsByField,
  pickedJobCount,
  searchWorkGroups,
  toggleGroup,
  workGroups,
  type MainCategory,
  type OfferableService,
  type WorkGroup,
  type WorkKind,
} from "@vsolve/query/native";
import { Image } from "expo-image";
import { Check, Search, Wrench } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { SelectableRow } from "@/features/application/view/selectable-row";

import { WorkKindLegend, WorkKindTag } from "./work-kind-tag";

export interface WorkGroupPickerProps {
  mainCategories: readonly MainCategory[];
  services: readonly OfferableService[];
  /** Every picked variant id, whatever its kind. */
  picked: readonly string[];
  onChange: (picked: string[]) => void;
  disabled?: boolean;
  /** Only these kinds are offered ("Add work" offers team and project work). */
  kinds?: readonly WorkKind[];
  /** Variants already the Partner's: shown ticked and locked. */
  locked?: ReadonlySet<string>;
  /** Group keys with a pick that cannot be sent yet. */
  notOpenYet?: ReadonlySet<string>;
}

/**
 * "Work you do": fields, then the photo tiles a customer taps, then the jobs inside a tile.
 * The same rules as the website (`@vsolve/query/native` → partner-work-picker).
 */
export function WorkGroupPicker({
  mainCategories,
  services,
  picked,
  onChange,
  disabled = false,
  kinds,
  locked,
  notOpenYet,
}: WorkGroupPickerProps) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [chosenField, setChosenField] = useState<string | null>(null);
  const [jobsOf, setJobsOf] = useState<WorkGroup | null>(null);

  const groups = useMemo(() => workGroups(services, { kinds }), [services, kinds]);
  const fields = useMemo(
    () => fieldsWithWork(mainCategories, services, kinds),
    [mainCategories, services, kinds],
  );
  const counts = useMemo(() => pickedGroupsByField(groups, picked), [groups, picked]);
  const shownKinds = useMemo(
    () => WORK_KINDS.filter((kind) => groups.some((group) => group.kinds.includes(kind))),
    [groups],
  );

  const field =
    chosenField ?? fields.find((candidate) => counts.has(candidate.name))?.name ?? fields[0]?.name ?? null;
  const term = search.trim();
  const shown = term ? searchWorkGroups(groups, term) : groups.filter((group) => group.categoryName === field);
  const summary = pickSummary(groups, picked);
  const lockedIds = locked ?? new Set<string>();

  function toggle(group: WorkGroup) {
    if (disabled) return;
    const open = group.variantIds.filter((id) => !lockedIds.has(id));
    onChange(toggleGroup({ variantIds: open }, picked));
  }

  if (fields.length === 0) {
    return (
      <Text className="rounded-control border border-line bg-surface p-4 text-sm text-text-secondary">
        {t("work.picker.empty")}
      </Text>
    );
  }

  return (
    <View className="gap-4">
      <WorkKindLegend kinds={shownKinds} />

      <View className="flex-row items-center gap-2 rounded-control border border-line bg-surface px-3">
        <Search size={16} color={COLOR_TOKENS.textMuted} />
        <Input
          accessibilityLabel={t("work.picker.search.label")}
          value={search}
          onChangeText={setSearch}
          placeholder={t("work.picker.search.placeholder")}
          className="flex-1 border-0 bg-transparent px-0"
          returnKeyType="search"
        />
      </View>

      {term ? null : (
        <View className="gap-2">
          <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
            {t("work.picker.fields")}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 pr-2">
            {fields.map((candidate) => {
              const active = candidate.name === field;
              const count = counts.get(candidate.name) ?? 0;
              return (
                <Pressable
                  key={candidate.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setChosenField(candidate.name)}
                  className={cn(
                    "w-28 items-center gap-1.5 rounded-card border p-2",
                    active ? "border-action bg-selected-surface" : "border-line bg-surface",
                  )}
                >
                  <View className="overflow-hidden rounded-control bg-surface-sunken">
                    <Photo url={candidate.imageUrl} size={56} radius={8} />
                  </View>
                  <Text className="text-center text-xs font-semibold text-navy-900">{candidate.name}</Text>
                  {count > 0 ? (
                    <View className="rounded-full bg-action px-2">
                      <Text className="text-xs font-bold text-text-inverse">
                        {t("work.picker.fieldPicked", { count })}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      <View className="gap-2">
        <Text className="text-sm font-bold text-navy-900">
          {term ? t("work.picker.searchResults", { term }) : t("work.picker.groupsIn", { field: field ?? "" })}
        </Text>
        {shown.length === 0 ? (
          <Text className="rounded-control border border-line bg-surface p-4 text-sm text-text-secondary">
            {t("work.picker.noResults", { term })}
          </Text>
        ) : (
          <View className="flex-row flex-wrap justify-between gap-y-2.5">
            {shown.map((group) => (
              <View key={group.key} className="w-[48.5%]">
                <GroupTile
                  group={group}
                  picked={picked}
                  lockedIds={lockedIds}
                  disabled={disabled}
                  showField={Boolean(term)}
                  notOpenYet={notOpenYet?.has(group.key) ?? false}
                  onToggle={() => toggle(group)}
                  onChooseJobs={() => setJobsOf(group)}
                />
              </View>
            ))}
          </View>
        )}
      </View>

      <View
        accessibilityLiveRegion="polite"
        className={cn("rounded-control px-3 py-2", summary.groups > 0 ? "bg-selected-surface" : "bg-surface-sunken")}
      >
        <Text
          className={cn(
            "text-sm font-semibold",
            summary.groups > 0 ? "text-navy-900" : "text-text-secondary",
          )}
        >
          {summary.groups > 0
            ? t("work.picker.summary", { groups: summary.groups, jobs: summary.jobs })
            : t("work.picker.summaryNone")}
        </Text>
      </View>

      {jobsOf ? (
        <JobsSheet
          group={jobsOf}
          picked={picked}
          lockedIds={lockedIds}
          disabled={disabled}
          onChange={onChange}
          onClose={() => setJobsOf(null)}
        />
      ) : null}
    </View>
  );
}

/**
 * A tile photo. Sized with `style`, never `className`: expo-image takes no NativeWind classes in
 * this app, so a class-sized image has no width or height and draws nothing (the 1.138.0 tiles
 * shipped blank that way). `"fill"` covers its parent; a number is a square that many points wide.
 */
function Photo({ url, size, radius = 0 }: { url: string; size: number | "fill"; radius?: number }) {
  const box =
    size === "fill"
      ? { position: "absolute" as const, top: 0, right: 0, bottom: 0, left: 0 }
      : { width: size, height: size };
  if (!url) {
    return (
      <View style={[box, { borderRadius: radius }]} className="items-center justify-center bg-surface-sunken">
        <Wrench size={20} color={COLOR_TOKENS.textMuted} />
      </View>
    );
  }
  return (
    <Image
      source={{ uri: url }}
      style={[box, { borderRadius: radius }]}
      contentFit="cover"
      transition={150}
      cachePolicy="memory-disk"
      accessibilityIgnoresInvertColors
    />
  );
}

function GroupTile({
  group,
  picked,
  lockedIds,
  disabled,
  showField,
  notOpenYet,
  onToggle,
  onChooseJobs,
}: {
  group: WorkGroup;
  picked: readonly string[];
  lockedIds: ReadonlySet<string>;
  disabled: boolean;
  showField: boolean;
  notOpenYet: boolean;
  onToggle: () => void;
  onChooseJobs: () => void;
}) {
  const t = useT();
  const isLocked = group.variantIds.every((id) => lockedIds.has(id));
  const selected = isLocked || isGroupPicked(group, picked);
  const total = group.services.length;
  const count = pickedJobCount(group, picked);

  return (
    <View
      className={cn(
        "overflow-hidden rounded-card border bg-surface",
        selected ? "border-2 border-action" : "border-line",
      )}
    >
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: selected, disabled: disabled || isLocked }}
        accessibilityLabel={group.name}
        disabled={disabled || isLocked}
        onPress={onToggle}
      >
        <View className="bg-surface-sunken" style={{ width: "100%", aspectRatio: 4 / 3 }}>
          <Photo url={group.imageUrl} size="fill" />
          <View
            className={cn(
              "absolute right-2 top-2 h-7 w-7 items-center justify-center rounded-full border-2",
              selected ? "border-action bg-action" : "border-surface bg-surface/70",
            )}
          >
            {selected ? <Check size={14} strokeWidth={3} color={COLOR_TOKENS.textInverse} /> : null}
          </View>
        </View>
        <View className="gap-1.5 p-2.5">
          {showField ? <Text className="text-xs font-semibold text-text-muted">{group.categoryName}</Text> : null}
          <Text className="text-sm font-bold text-navy-900">{group.name}</Text>
          <View className="flex-row flex-wrap gap-1">
            {group.kinds.map((kind) => (
              <WorkKindTag key={kind} kind={kind} />
            ))}
          </View>
          <Text className="text-xs text-text-muted">
            {isLocked
              ? t("work.add.already")
              : selected
                ? t("work.picker.jobsPicked", { picked: count, total })
                : t("work.picker.jobs", { count: total })}
          </Text>
          {notOpenYet ? <Badge tone="warning">{t("work.picker.notOpenYet")}</Badge> : null}
        </View>
      </Pressable>
      {selected && !isLocked && total > 1 ? (
        <Pressable
          accessibilityRole="button"
          disabled={disabled}
          onPress={onChooseJobs}
          className="min-h-11 justify-center border-t border-line px-2.5 py-2"
        >
          <Text className="text-xs font-bold text-navy-700">{t("work.picker.chooseJobs")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function JobsSheet({
  group,
  picked,
  lockedIds,
  disabled,
  onChange,
  onClose,
}: {
  group: WorkGroup;
  picked: readonly string[];
  lockedIds: ReadonlySet<string>;
  disabled: boolean;
  onChange: (picked: string[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const mixed = group.kinds.length > 1;
  return (
    <Sheet
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t("work.picker.jobsSheet.title", { group: group.name })}
      description={t("work.picker.jobsSheet.description")}
      footer={
        <Button block onPress={onClose}>
          {t("work.picker.jobsSheet.done")}
        </Button>
      }
    >
      <View className="gap-2">
        {group.services.map((service) => {
          const isLocked = service.variantIds.every((id) => lockedIds.has(id));
          const checked = isLocked || service.variantIds.some((id) => picked.includes(id));
          return (
            <SelectableRow
              key={service.serviceId}
              checked={checked}
              disabled={disabled || isLocked}
              onChange={() =>
                onChange(
                  checked
                    ? picked.filter((id) => !service.variantIds.includes(id))
                    : Array.from(new Set([...picked, ...service.variantIds])),
                )
              }
              label={service.serviceName}
              caption={mixed ? t(`work.kind.${service.workKind}`) : undefined}
            />
          );
        })}
      </View>
    </Sheet>
  );
}
