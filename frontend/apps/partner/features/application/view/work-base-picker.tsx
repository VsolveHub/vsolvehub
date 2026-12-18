"use client";

import { Button, Input, Spinner, useT } from "@vsolve/ui";
import { LocateFixed, MapPin } from "lucide-react";
import { getApiClient } from "@/lib/api/browser";
import { distances } from "@vsolve/query/partner-preferences";
import { useWorkBasePicker, type PickerProps } from "@vsolve/query/partner-coverage";
import { Choice } from "./choice";

function currentPosition() {
  return new Promise<GeolocationCoordinates>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("unsupported"));
    navigator.geolocation.getCurrentPosition(({ coords }) => resolve(coords), reject, {
      enableHighAccuracy: true, maximumAge: 30000, timeout: 15000,
    });
  });
}

export function WorkBasePicker(props: PickerProps) {
  const t = useT();
  const picker = useWorkBasePicker(props, getApiClient, currentPosition);
  const { active, pin, places, preview, areas, working, searching, search } = picker;
  const { disabled, onRequest } = props;
  const { requestPin, options, loading } = picker;
  return (
    <div className="flex flex-col gap-3">
      {picker.editing ? <>
        <Button block variant="primary" icon={<LocateFixed size={18} aria-hidden />}
          disabled={disabled || working} loading={working} onClick={() => picker.find()}>
          {t("apply.areas.useMyLocation")}
        </Button>
        <Input value={search} placeholder={t("apply.areas.search")} aria-label={t("apply.areas.search")}
          disabled={disabled || working} onChange={event => picker.setSearch(event.target.value)} />
        {searching && places.isFetching && <Spinner size="sm" />}
        {options.map(place => (
          <Button key={[place.latitude, place.longitude, place.label].join(":")} variant="outline"
            disabled={disabled || working} onClick={() => picker.find(place)}>
            {place.label}
          </Button>
        ))}
        {searching && places.isSuccess && !options.length && <p className="text-sm text-text-secondary">{t("coverage.empty")}</p>}
        {(picker.failed || (searching && places.isError)) && (
          <p role="alert" className="text-sm text-danger-text">
            {t(picker.denied ? "apply.areas.locationDenied" : "coverage.error")}
          </p>
        )}
      </> : <>
        <div className="flex flex-row items-center gap-2 rounded-control border border-line bg-surface p-3">
          <MapPin size={18} aria-hidden className="text-action" />
          <p className="flex-1 text-sm font-semibold text-text">{[picker.label, pin].filter(Boolean).join(" · ")}</p>
          {!disabled && <Button variant="ghost" onClick={picker.changeLocation}>{t("coverage.change")}</Button>}
        </div>
        <p className="font-semibold text-text">{t("coverage.distance")}</p>
        <div className="flex flex-row flex-wrap gap-2">
          {distances.map(km => (
            <Choice key={km} label={t("prefs.km", { km })} disabled={disabled}
              selected={active?.travel_radius_km === km} onPress={() => picker.choose(km)} />
          ))}
        </div>
        {active && <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-text">{t("coverage.nearby")}</p>
          {areas.length > 0 && <p className="text-sm text-text-secondary">
            {(picker.expanded ? areas : areas.slice(0, 3)).join(" · ")}
          </p>}
          {areas.length > 3 && <Button variant="ghost" onClick={() => picker.setExpanded(!picker.expanded)}>
            {picker.expanded ? t("coverage.less") : t("coverage.more", { count: areas.length - 3 })}
          </Button>}
          {loading && <Spinner size="sm" />}
          {!loading && (preview.isError || preview.data?.pending) && <>
            <p className="text-sm text-text-secondary">{t("coverage.partial")}</p>
            <Button variant="outline" onClick={() => void preview.refetch()}>{t("common.tryAgain")}</Button>
          </>}
          {!loading && preview.isSuccess && !preview.data.pending && !areas.length &&
            <p className="text-sm text-text-secondary">{t("coverage.unserved")}</p>}
          {areas.length > 0 && <p className="text-xs text-text-secondary">{t("coverage.info")}</p>}
        </div>}
      </>}
      {requestPin && onRequest && !disabled && <Button variant="outline" disabled={working}
        onClick={() => { picker.cancel(); onRequest(requestPin); }}>
        {t("coverage.request", { pin: requestPin })}
      </Button>}
      {picker.canCancel && !disabled && (picker.editing || !active || active !== props.value) &&
        <Button variant="ghost" disabled={working} onClick={picker.cancel}>{t("common.cancel")}</Button>}
    </div>
  );
}
