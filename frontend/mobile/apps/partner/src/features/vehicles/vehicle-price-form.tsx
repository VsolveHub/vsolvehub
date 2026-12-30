import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  hasLiveSwitch,
  paiseFrom,
  priceBody,
  priceErrors,
  priceOf,
  vehiclePath,
  type Vehicle,
  type VehiclePrice,
} from "@vsolve/query/vehicle-listing";
import { useVehicleChanges } from "@vsolve/query/vehicle-listing-api";
import {
  PlaceSearch,
  getApiClient,
  getCurrentPosition,
  useReverseGeocode,
  type ResolvedLocation,
} from "@vsolve/mobile-core";
import {
  ErrorAnchor,
  Field,
  formatMoney,
  useScrollToError,
  useT,
  useToast,
} from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { LocateFixed, MapPin, Wallet } from "lucide-react-native";
import { useState } from "react";

import { safeBack } from "@/features/session/safe-back";

import { PlaceMap } from "./place-map";
import {
  Action,
  Choices,
  Grid,
  Half,
  Note,
  Outline,
  Panel,
  PanelTitle,
  Rule,
  SwitchRow,
  TextAction,
  TextBox,
  VehicleScreen,
  VehicleSheet,
  Whole,
} from "./vehicle-kit";

type TextField = {
  [Key in keyof VehiclePrice]: VehiclePrice[Key] extends string ? Key : never;
}[keyof VehiclePrice];

/** The phone's way to set the pin: search for the place, or stand at it. */
function PinSheet({
  open,
  onClose,
  onPicked,
}: {
  open: boolean;
  onClose: () => void;
  onPicked: (pin: { latitude: string; longitude: string }, place: ResolvedLocation | null) => void;
}) {
  const t = useT();
  const geocode = useReverseGeocode();
  const [locating, setLocating] = useState(false);
  const [failed, setFailed] = useState(false);
  const place = (latitude: string, longitude: string) =>
    geocode.mutate(
      { latitude, longitude },
      {
        onSuccess: (found) => onPicked({ latitude, longitude }, found),
        // The pin is still the pin; only the address text could not be filled in.
        onError: () => onPicked({ latitude, longitude }, null),
      },
    );
  const locate = async () => {
    setLocating(true);
    setFailed(false);
    try {
      const { coords } = await getCurrentPosition({ maxAgeMs: 10_000 });
      place(coords.latitude.toFixed(6), coords.longitude.toFixed(6));
    } catch {
      setFailed(true);
    } finally {
      setLocating(false);
    }
  };
  return (
    <VehicleSheet open={open} onClose={onClose} title={t("vehicles.v3.adjustPin")}>
      <PlaceSearch
        placeholder={t("vehicles.price.search")}
        onPick={(found) => place(found.latitude, found.longitude)}
      />
      <Outline
        icon={LocateFixed}
        label={t("vehicles.price.useLocation")}
        busy={locating || geocode.isPending}
        onPress={() => void locate()}
      />
      {failed ? (
        <Note tone="danger" alert>
          {t("vehicles.price.locationFailed")}
        </Note>
      ) : null}
    </VehicleSheet>
  );
}

/** P15. Price, distance, late fee and the pickup place. */
export function VehiclePriceForm({ vehicle }: { vehicle: Vehicle }) {
  const t = useT();
  const router = useRouter();
  const { notify } = useToast();
  const errorScroll = useScrollToError();
  const { save } = useVehicleChanges(getApiClient(), vehicle.id);
  const [price, setPrice] = useState(() => priceOf(vehicle));
  const [checked, setChecked] = useState(false);
  const [pinning, setPinning] = useState(false);
  const adding = vehicle.state === "DRAFT";
  const errors = priceErrors(price);
  const daily = paiseFrom(price.daily) ?? 0;
  const change = (patch: Partial<VehiclePrice>) => setPrice((before) => ({ ...before, ...patch }));

  const submit = () => {
    setChecked(true);
    if (Object.keys(errors).length > 0) {
      errorScroll.showFirstError();
      return;
    }
    save.mutate(priceBody(price), {
      onSuccess: () => {
        if (adding) {
          router.push(vehiclePath(vehicle.id, "preview") as never);
          return;
        }
        notify(t("vehicles.saved"), "success");
        safeBack(router);
      },
    });
  };

  const textField = (
    field: TextField,
    options: { keyboard?: "decimal-pad" | "number-pad"; max: number; wide?: boolean },
  ) => {
    const key = checked ? errors[field] : undefined;
    const Cell = options.wide ? Whole : Half;
    return (
      <Cell>
        <Field
          label={t(`vehicles.price.${field}`)}
          error={key ? t(key) : undefined}
          showOptional={false}
        >
          <TextBox
            keyboardType={options.keyboard ?? "default"}
            maxLength={options.max}
            autoComplete="off"
            value={price[field]}
            onChangeText={(text) => change({ [field]: text })}
          />
        </Field>
      </Cell>
    );
  };
  const amount = { keyboard: "decimal-pad", max: 11 } as const;

  return (
    <VehicleScreen
      title={t("vehicles.page.price")}
      step={adding ? 3 : undefined}
      errorScroll={errorScroll}
      footer={
        <Action
          label={t(adding ? "vehicles.price.toPreview" : "vehicles.save")}
          busy={save.isPending}
          onPress={submit}
        />
      }
    >
      <Panel>
        <PanelTitle>{t("vehicles.price.title")}</PanelTitle>
        <Grid>
          {textField("daily", amount)}
          {textField("deposit", amount)}
        </Grid>
        {daily >= 100 ? (
          <Note tone="success" icon={Wallet}>
            {t("vehicles.price.earn", { amount: formatMoney(daily) })}
          </Note>
        ) : null}
      </Panel>

      <Panel>
        <PanelTitle>{t("vehicles.price.distance")}</PanelTitle>
        <Choices
          equal
          label={t("vehicles.price.distance")}
          options={[
            { value: "unlimited", label: t("vehicles.price.unlimited") },
            { value: "limited", label: t("vehicles.price.limited") },
          ]}
          value={price.unlimited ? "unlimited" : "limited"}
          onChange={(value) => change({ unlimited: value === "unlimited" })}
        />
        <Grid>
          {price.unlimited ? null : textField("kmPerDay", { keyboard: "number-pad", max: 5 })}
          {price.unlimited ? null : textField("extraKm", amount)}
          {textField("lateFee", { ...amount, wide: true })}
        </Grid>
      </Panel>

      <Panel>
        <PanelTitle>{t("vehicles.price.pickup")}</PanelTitle>
        <Grid>
          {textField("address", { max: 240, wide: true })}
          {textField("area", { max: 120, wide: true })}
          {textField("city", { max: 120 })}
          {textField("pincode", { keyboard: "number-pad", max: 6 })}
        </Grid>
        <PlaceMap
          name={price.area || price.city}
          latitude={price.pin?.latitude}
          longitude={price.pin?.longitude}
        />
        <TextAction icon={MapPin} label={t("vehicles.v3.adjustPin")} onPress={() => setPinning(true)} />
        {checked && errors.pin ? (
          <ErrorAnchor>
            <Note tone="danger" alert>
              {t(errors.pin)}
            </Note>
          </ErrorAnchor>
        ) : null}
        <SwitchRow
          label={t("vehicles.price.delivery")}
          on={price.delivery}
          onChange={(delivery) => change({ delivery })}
        />
        {hasLiveSwitch(vehicle.state) ? null : (
          <>
            <Rule />
            <SwitchRow
              label={t("vehicles.price.goLive")}
              on={price.goLive}
              onChange={(goLive) => change({ goLive })}
            />
          </>
        )}
      </Panel>
      {pinning ? (
        <PinSheet
          open
          onClose={() => setPinning(false)}
          onPicked={(pin, place) => {
            setPinning(false);
            setPrice((before) => ({
              ...before,
              pin,
              address: before.address.trim() ? before.address : (place?.line1 ?? ""),
              area: place?.locality || before.area,
              city: place?.city || before.city,
              pincode: place?.postal_code || before.pincode,
            }));
          }}
        />
      ) : null}

      {adding ? null : <Note>{t("vehicles.price.newOnly")}</Note>}
      {checked && Object.keys(errors).length > 0 ? (
        <Note tone="danger" alert>
          {t("vehicles.error.check")}
        </Note>
      ) : null}
      {save.isError ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(save.error)}
        </Note>
      ) : null}
    </VehicleScreen>
  );
}
