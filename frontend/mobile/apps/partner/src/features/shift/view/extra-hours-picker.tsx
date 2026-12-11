import {
  EXTRA_HOURS_MAX,
  EXTRA_HOURS_MORE_FROM,
  EXTRA_HOURS_QUICK,
  clampExtraHours,
  extraHoursChoice,
} from "@vsolve/query/native";
import { ChoiceChips, QuantityStepper, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";

/**
 * "Any extra hours today?" — None, 1 h, 2 h, 3 h, and a stepper behind "More" up to the server's
 * twelve. Both places a lead asks for overtime (the evening close and the late "I worked longer"
 * ask) render this, so the choices and the ceiling cannot drift apart. Twin of the website's
 * `ExtraHoursPicker`; the choices and the cap come from the shared `crew-day` module.
 */
export function ExtraHoursPicker({
  label,
  name,
  hours,
  onChange,
  disabled,
}: {
  readonly label: string;
  readonly name: string;
  readonly hours: number;
  readonly onChange: (hours: number) => void;
  readonly disabled?: boolean;
}) {
  const t = useT();
  const [moreOpen, setMoreOpen] = useState(hours >= EXTRA_HOURS_MORE_FROM);
  const choice = extraHoursChoice(hours, moreOpen);

  const options = [
    ...EXTRA_HOURS_QUICK.map((quick) => ({
      value: String(quick),
      label: quick === 0 ? t("work.eveningClose.overtime.none") : t("work.eveningClose.overtime.hours", { hours: quick }),
    })),
    { value: "more", label: t("work.eveningClose.overtime.more") },
  ];

  return (
    <View className="gap-2">
      <ChoiceChips
        label={label}
        name={name}
        layout="bar"
        options={options}
        value={choice}
        disabled={disabled}
        onChange={(value) => {
          if (value === "more") {
            setMoreOpen(true);
            onChange(Math.max(hours, EXTRA_HOURS_MORE_FROM));
            return;
          }
          setMoreOpen(false);
          onChange(Number.parseInt(value, 10));
        }}
      />
      {choice === "more" ? (
        <QuantityStepper
          label={t("work.eveningClose.overtime.moreLabel")}
          value={clampExtraHours(hours)}
          onChange={(next) => onChange(clampExtraHours(next))}
          min={EXTRA_HOURS_MORE_FROM}
          max={EXTRA_HOURS_MAX}
          decrementLabel={t("work.eveningClose.overtime.oneLess")}
          incrementLabel={t("work.eveningClose.overtime.oneMore")}
          disabled={disabled}
        />
      ) : null}
    </View>
  );
}
