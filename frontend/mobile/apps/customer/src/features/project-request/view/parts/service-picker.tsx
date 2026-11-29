// Ported from frontend/apps/customer/features/project-request/view/parts/service-picker.tsx
import { Button, Dialog, Disclosure, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SvgXml } from "react-native-svg";

import { GridRows } from "@/features/booking/view/parts/grid-rows";
import {
  FIT_OUT_SERVICE_OPTIONS,
  fitOutServiceArtwork,
  type FitOutServiceOption,
} from "@/features/requirement/model/fit-out-services";

/**
 * A choice whose options carry published detail: picture cards, a dialog with the facts and
 * what is and is not included, then "Continue with this". Once chosen, one card stands for the
 * choice with "View details" and "Change".
 */
export interface ServicePickerProps {
  options: readonly { value: string; label: string; description?: string }[];
  value: string | null;
  onChange: (value: string) => void;
}

function detailFor(value: string): FitOutServiceOption | null {
  return FIT_OUT_SERVICE_OPTIONS.find((option) => option.value === value) ?? null;
}

/** True when at least one option has the published detail this picker is for. */
export function hasServiceDetail(options: readonly { value: string }[]): boolean {
  if (options.length === 0) return false;
  return options.some((option) => detailFor(option.value) !== null);
}

const SVG_PREFIX = "data:image/svg+xml;charset=UTF-8,";

/** The artwork's SVG source, for `SvgXml` (the web paints the same data URI as a background). */
function artworkXml(detail: FitOutServiceOption): string {
  const uri = fitOutServiceArtwork(detail);
  return uri.startsWith(SVG_PREFIX) ? decodeURIComponent(uri.slice(SVG_PREFIX.length)) : uri;
}

/** The web's `bg-cover`: the 200×140 artwork scaled to fill, cropped at the edges. */
function Artwork({ detail }: { detail: FitOutServiceOption }) {
  return (
    <View className="absolute inset-0 overflow-hidden">
      <SvgXml
        xml={artworkXml(detail)}
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid slice"
      />
    </View>
  );
}

export function ServicePicker({ options, value, onChange }: ServicePickerProps) {
  const [open, setOpen] = useState<string | null>(null);
  const [isBrowsing, setIsBrowsing] = useState(false);

  const opened = open === null ? null : detailFor(open);
  const openedOption = options.find((option) => option.value === open) ?? null;
  const chosenOption = options.find((option) => option.value === value) ?? null;

  const showList = chosenOption === null || isBrowsing;

  return (
    <View className="gap-2.5">
      {chosenOption !== null && !isBrowsing ? (
        <ChosenService
          option={chosenOption}
          detail={detailFor(chosenOption.value)}
          onViewDetails={() => setOpen(chosenOption.value)}
          onChange={() => setIsBrowsing(true)}
        />
      ) : null}

      {showList ? (
        <>
          <GridRows columns={2}>
            {options.map((option) => (
              <ServiceTile
                key={option.value}
                option={option}
                detail={detailFor(option.value)}
                isChosen={value === option.value}
                onOpen={() => setOpen(option.value)}
              />
            ))}
          </GridRows>

          {chosenOption !== null ? (
            <Button variant="ghost" onPress={() => setIsBrowsing(false)}>
              {`Keep ${chosenOption.label}`}
            </Button>
          ) : null}
        </>
      ) : null}

      <Dialog
        open={open !== null}
        onOpenChange={(next) => {
          if (!next) setOpen(null);
        }}
        title={openedOption?.label ?? "Service details"}
        description={openedOption?.description ?? opened?.description}
        footer={
          open === null ? undefined : (
            <>
              <Button variant="ghost" onPress={() => setOpen(null)}>
                Close
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  onChange(open);
                  setOpen(null);
                  setIsBrowsing(false);
                }}
              >
                Continue with this
              </Button>
            </>
          )
        }
      >
        {opened === null ? (
          <Text className="py-2 text-sm leading-6 text-text-secondary">
            We will save this as your service selection and ask about the site and timing next.
          </Text>
        ) : (
          <ScrollView>
            <View className="gap-4 pb-2">
              <View className="h-36 overflow-hidden rounded-card">
                <Artwork detail={opened} />
              </View>

              <View className="flex-row flex-wrap gap-1.5">
                {opened.facts.map((fact) => (
                  <View key={fact} className="rounded-full bg-surface-sunken px-2.5 py-1">
                    <Text className="text-xs font-semibold text-text-secondary">{fact}</Text>
                  </View>
                ))}
              </View>

              <DetailList title="What is included" items={opened.included} tone="included" />
              <DetailList
                title="What is not included"
                items={opened.notIncluded}
                tone="excluded"
              />

              {opened.faqs.length > 0 ? (
                <View className="rounded-card border border-line bg-surface p-3.5">
                  <Text className="text-[11px] font-bold uppercase tracking-[1.3px] text-text-secondary">
                    Common questions
                  </Text>
                  <View className="mt-2">
                    {opened.faqs.map((faq, index) => (
                      <Disclosure
                        key={faq.question}
                        summary={faq.question}
                        className={index === 0 ? "pb-2.5" : "border-t border-line py-2.5"}
                      >
                        <Text className="mt-1.5 text-[13px] leading-5 text-text-secondary">
                          {faq.answer}
                        </Text>
                      </Disclosure>
                    ))}
                  </View>
                </View>
              ) : null}
            </View>
          </ScrollView>
        )}
      </Dialog>
    </View>
  );
}

function ServiceTile({
  option,
  detail,
  isChosen,
  onOpen,
}: {
  option: { value: string; label: string; description?: string };
  detail: FitOutServiceOption | null;
  isChosen: boolean;
  onOpen: () => void;
}) {
  const description = option.description ?? detail?.description;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${option.label}.${isChosen ? " Currently selected." : ""} Open details`}
      onPress={onOpen}
      className={`flex-1 overflow-hidden rounded-[14px] bg-surface ${
        isChosen ? "border-2 border-action-secondary" : "border border-line active:bg-surface-hover"
      }`}
    >
      {detail !== null ? (
        <View className="relative w-full" style={{ aspectRatio: 4 / 3 }}>
          <Artwork detail={detail} />
          <View className="absolute left-1.5 right-1.5 top-1.5 rounded-full bg-surface/90 px-2 py-0.5">
            <Text
              numberOfLines={1}
              className="text-[9px] font-bold uppercase tracking-[0.9px] text-text"
            >
              {detail.eyebrow}
            </Text>
          </View>
          {isChosen ? (
            <View className="absolute bottom-1.5 right-1.5 rounded-full bg-action-secondary px-1.5 py-0.5">
              <Text className="text-[9px] font-bold text-action-secondary-text">Selected</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <View className="flex-1 p-2.5">
        <Text className="text-[13.5px] font-bold leading-[18px] text-text">{option.label}</Text>
        {description ? (
          <Text numberOfLines={2} className="mt-1 text-[11.5px] leading-4 text-text-muted">
            {description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function ChosenService({
  option,
  detail,
  onViewDetails,
  onChange,
}: {
  option: { value: string; label: string; description?: string };
  detail: FitOutServiceOption | null;
  onViewDetails: () => void;
  onChange: () => void;
}) {
  return (
    <View className="overflow-hidden rounded-[14px] border-2 border-action-secondary bg-surface">
      <View className="flex-row gap-3 p-3">
        {detail !== null ? (
          <View className="h-16 w-20 shrink-0 overflow-hidden rounded-control">
            <Artwork detail={detail} />
          </View>
        ) : null}

        <View className="min-w-0 flex-1">
          <View className="flex-row items-start justify-between gap-2">
            <Text className="min-w-0 flex-1 text-[15px] font-bold leading-5 text-text">
              {option.label}
            </Text>
            <View className="shrink-0 rounded-full bg-action-secondary px-2 py-0.5">
              <Text className="text-[10px] font-bold text-action-secondary-text">Selected</Text>
            </View>
          </View>
          <Text numberOfLines={2} className="mt-1 text-[12.5px] leading-[18px] text-text-secondary">
            {option.description ?? detail?.description}
          </Text>
        </View>
      </View>

      {detail !== null && detail.facts.length > 0 ? (
        <View className="flex-row flex-wrap gap-1.5 border-t border-line px-3 py-2">
          {detail.facts.map((fact) => (
            <View key={fact} className="rounded-full bg-surface-sunken px-2 py-0.5">
              <Text className="text-[11px] font-medium text-text-secondary">{fact}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View className="flex-row border-t border-line">
        <Pressable
          accessibilityRole="button"
          onPress={onViewDetails}
          className="min-h-11 flex-1 items-center justify-center border-r border-line active:bg-surface-hover"
        >
          <Text className="text-[13px] font-semibold text-text-link">View details</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={onChange}
          className="min-h-11 flex-1 items-center justify-center active:bg-surface-hover"
        >
          <Text className="text-[13px] font-semibold text-text-secondary">Change</Text>
        </Pressable>
      </View>
    </View>
  );
}

function DetailList({
  title,
  items,
  tone,
}: {
  title: string;
  items: readonly string[];
  tone: "included" | "excluded";
}) {
  if (items.length === 0) return null;

  return (
    <View
      className={`rounded-card border p-3.5 ${
        tone === "included"
          ? "border-success-line bg-success-surface"
          : "border-line bg-surface-sunken"
      }`}
    >
      <Text className="text-[11px] font-bold uppercase tracking-[1.3px] text-text-secondary">
        {title}
      </Text>
      <View className="mt-2 gap-1.5">
        {items.map((item) => (
          <View key={item} className="flex-row gap-2">
            <Text
              className={`text-[13px] leading-5 ${
                tone === "included" ? "font-bold text-success-text" : "text-text-muted"
              }`}
            >
              {tone === "included" ? "+" : "−"}
            </Text>
            <Text className="min-w-0 flex-1 text-[13px] leading-5 text-text">{item}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
