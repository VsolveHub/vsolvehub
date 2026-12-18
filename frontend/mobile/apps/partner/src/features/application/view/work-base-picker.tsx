// Ported from frontend/apps/partner/features/application/view/work-base-picker.tsx
import { getApiClient, getCurrentPosition } from "@vsolve/mobile-core";
import { Button, COLOR_TOKENS, Input, Spinner, Text, useT } from "@vsolve/mobile-ui";
import { LocateFixed, MapPin } from "lucide-react-native";
import { View } from "react-native";
import { distances } from "@vsolve/query/partner-preferences";
import { useWorkBasePicker, type PickerProps } from "@vsolve/query/partner-coverage";
import { Choice } from "./choice";

async function currentPosition() {
  return (await getCurrentPosition()).coords;
}

export function WorkBasePicker(props: PickerProps) {
  const t = useT();
  const picker = useWorkBasePicker(props, getApiClient, currentPosition);
  const { active, pin, places, preview, areas, working, searching, search } = picker;
  const { disabled, onRequest } = props;
  const { requestPin, options, loading } = picker;
  return (
    <View className="flex flex-col gap-3">
      {picker.editing ? <>
        <Button block variant="primary" icon={<LocateFixed size={18} color={COLOR_TOKENS.actionText} />}
          disabled={disabled || working} loading={working} onPress={() => picker.find()}>
          {t("apply.areas.useMyLocation")}
        </Button>
        <Input value={search} placeholder={t("apply.areas.search")} accessibilityLabel={t("apply.areas.search")}
          editable={!disabled && !working} onChangeText={picker.setSearch} />
        {searching && places.isFetching && <Spinner size="sm" />}
        {options.map(place => (
          <Button key={[place.latitude, place.longitude, place.label].join(":")} variant="outline"
            disabled={disabled || working} onPress={() => picker.find(place)}>
            {place.label}
          </Button>
        ))}
        {searching && places.isSuccess && !options.length && <Text className="text-sm text-text-secondary">{t("coverage.empty")}</Text>}
        {(picker.failed || (searching && places.isError)) && (
          <Text accessibilityRole="alert" className="text-sm text-danger-text">
            {t(picker.denied ? "apply.areas.locationDenied" : "coverage.error")}
          </Text>
        )}
      </> : <>
        <View className="flex flex-row items-center gap-2 rounded-control border border-line bg-surface p-3">
          <MapPin size={18} color={COLOR_TOKENS.action} />
          <Text className="flex-1 text-sm font-semibold text-text">{[picker.label, pin].filter(Boolean).join(" · ")}</Text>
          {!disabled && <Button variant="ghost" onPress={picker.changeLocation}>{t("coverage.change")}</Button>}
        </View>
        <Text className="font-semibold text-text">{t("coverage.distance")}</Text>
        <View className="flex flex-row flex-wrap gap-2">
          {distances.map(km => (
            <Choice key={km} label={t("prefs.km", { km })} disabled={disabled}
              selected={active?.travel_radius_km === km} onPress={() => picker.choose(km)} />
          ))}
        </View>
        {active && <View className="flex flex-col gap-2">
          <Text className="text-sm font-semibold text-text">{t("coverage.nearby")}</Text>
          {areas.length > 0 && <Text className="text-sm text-text-secondary">
            {(picker.expanded ? areas : areas.slice(0, 3)).join(" · ")}
          </Text>}
          {areas.length > 3 && <Button variant="ghost" onPress={() => picker.setExpanded(!picker.expanded)}>
            {picker.expanded ? t("coverage.less") : t("coverage.more", { count: areas.length - 3 })}
          </Button>}
          {loading && <Spinner size="sm" />}
          {!loading && (preview.isError || preview.data?.pending) && <>
            <Text className="text-sm text-text-secondary">{t("coverage.partial")}</Text>
            <Button variant="outline" onPress={() => void preview.refetch()}>{t("common.tryAgain")}</Button>
          </>}
          {!loading && preview.isSuccess && !preview.data.pending && !areas.length &&
            <Text className="text-sm text-text-secondary">{t("coverage.unserved")}</Text>}
          {areas.length > 0 && <Text className="text-xs text-text-secondary">{t("coverage.info")}</Text>}
        </View>}
      </>}
      {requestPin && onRequest && !disabled && <Button variant="outline" disabled={working}
        onPress={() => { picker.cancel(); onRequest(requestPin); }}>
        {t("coverage.request", { pin: requestPin })}
      </Button>}
      {picker.canCancel && !disabled && (picker.editing || !active || active !== props.value) &&
        <Button variant="ghost" disabled={working} onPress={picker.cancel}>{t("common.cancel")}</Button>}
    </View>
  );
}
