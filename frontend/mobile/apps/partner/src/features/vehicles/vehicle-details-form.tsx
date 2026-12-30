import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  BODY_TYPES,
  CAR_FEATURES,
  HELMET_CHOICES,
  NO_PHOTOS,
  SEAT_CHOICES,
  VEHICLE_FUELS,
  VEHICLE_KINDS,
  asksEngine,
  detailsBody,
  detailsErrors,
  detailsOf,
  gearboxesFor,
  isApproved,
  missingAngles,
  photosOf,
  vehiclePath,
  withKind,
  type Vehicle,
  type VehicleBodyType,
  type VehicleDetails,
  type VehicleFuel,
  type VehicleGearbox,
} from "@vsolve/query/vehicle-listing";
import { useCreateVehicle, useVehicleChanges } from "@vsolve/query/vehicle-listing-api";
import { getApiClient } from "@vsolve/mobile-core";
import { Field, useScrollToError, useT, useToast } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { safeBack } from "@/features/session/safe-back";

import {
  Action,
  CheckRow,
  Choices,
  Grid,
  Half,
  Note,
  Panel,
  PanelTitle,
  PickBox,
  TextBox,
  VehicleScreen,
  todayInIndia,
} from "./vehicle-kit";
import { VehiclePhotoGrid, type SlotStates } from "./vehicle-photos";

const TEXT_FIELDS = ["make", "model", "number", "year", "colour"] as const;

/** P13. Step 1 of a new vehicle, and the photos and details of one already listed. */
export function VehicleDetailsForm({ vehicle }: { vehicle: Vehicle | null }) {
  const t = useT();
  const router = useRouter();
  const { notify } = useToast();
  const errorScroll = useScrollToError();
  const [details, setDetails] = useState(() => detailsOf(vehicle));
  const [photos, setPhotos] = useState(() => (vehicle ? photosOf(vehicle) : NO_PHOTOS));
  const [slotStates, setSlotStates] = useState<SlotStates>({});
  const [checked, setChecked] = useState(false);

  const create = useCreateVehicle(getApiClient());
  const { save } = useVehicleChanges(getApiClient(), vehicle?.id ?? "");
  const saving = create.isPending || save.isPending;
  const failure = create.error ?? save.error;

  const adding = vehicle === null || vehicle.state === "DRAFT";
  const errors = detailsErrors(details, Number(todayInIndia().slice(0, 4)));
  const missing = missingAngles(details.kind, photos);
  const uploading = Object.values(slotStates).includes("uploading");
  const photoError = !checked
    ? undefined
    : uploading
      ? t("vehicles.photos.wait")
      : missing.length > 0
        ? t("vehicles.photos.missing", {
            names: missing.map((angle) => t(`vehicles.angle.${angle}`)).join(", "),
          })
        : undefined;
  const errorOf = (field: keyof VehicleDetails) => {
    const key = checked ? errors[field] : undefined;
    return key ? t(key) : undefined;
  };
  const change = (patch: Partial<VehicleDetails>) => setDetails((before) => ({ ...before, ...patch }));

  const submit = async () => {
    setChecked(true);
    if (Object.keys(errors).length > 0 || missing.length > 0 || uploading) {
      errorScroll.showFirstError();
      return;
    }
    const body = detailsBody(details, photos);
    try {
      if (vehicle) await save.mutateAsync(body);
      const id = vehicle?.id ?? (await create.mutateAsync(body)).id;
      if (adding) {
        // The new vehicle takes the place of this empty form, so Back never opens it again.
        if (vehicle) router.push(vehiclePath(id, "papers") as never);
        else router.replace(vehiclePath(id, "papers") as never);
        return;
      }
      notify(t("vehicles.saved"), "success");
      safeBack(router);
    } catch {
      // Shown below the form.
    }
  };

  const car = details.kind === "CAR";
  return (
    <VehicleScreen
      title={t(adding ? "vehicles.page.new" : "vehicles.page.details")}
      step={adding ? 1 : undefined}
      errorScroll={errorScroll}
      footer={
        <Action
          label={t(adding ? "vehicles.continue" : "vehicles.save")}
          busy={saving}
          onPress={() => void submit()}
        />
      }
    >
      <PanelTitle>{t("vehicles.kind.label")}</PanelTitle>
      <Choices
        equal
        label={t("vehicles.kind.label")}
        options={VEHICLE_KINDS.map((value) => ({ value, label: t(`vehicles.kind.${value}`) }))}
        value={details.kind}
        onChange={(kind) => setDetails((before) => withKind(before, kind))}
      />
      {vehicle && isApproved(vehicle.state) ? (
        <Note tone="warning">{t("vehicles.details.reviewNote")}</Note>
      ) : null}

      <VehiclePhotoGrid
        kind={details.kind}
        photos={photos}
        setPhotos={setPhotos}
        states={slotStates}
        setStates={setSlotStates}
        error={photoError}
      />

      <Panel>
        <PanelTitle>{t("vehicles.details.title")}</PanelTitle>
        <Grid>
          {TEXT_FIELDS.map((field) => (
            <Half key={field}>
              <Field label={t(`vehicles.field.${field}`)} error={errorOf(field)} showOptional={false}>
                <TextBox
                  value={details[field]}
                  keyboardType={field === "year" ? "number-pad" : "default"}
                  autoCapitalize={field === "number" ? "characters" : "words"}
                  autoCorrect={false}
                  maxLength={field === "year" ? 4 : field === "number" ? 16 : field === "colour" ? 40 : 60}
                  onChangeText={(text) => change({ [field]: text })}
                />
              </Field>
            </Half>
          ))}
          <Half>
            <Field label={t("vehicles.field.fuel")} showOptional={false}>
              <PickBox
                value={details.fuel}
                options={VEHICLE_FUELS.map((value) => ({ value, label: t(`vehicles.fuel.${value}`) }))}
                onChange={(event) => change({ fuel: event.target.value as VehicleFuel })}
              />
            </Field>
          </Half>
          <Half>
            <Field label={t("vehicles.field.gearbox")} showOptional={false}>
              <PickBox
                value={details.gearbox}
                options={gearboxesFor(details.kind).map((value) => ({
                  value,
                  label: t(`vehicles.gearbox.${value}`),
                }))}
                onChange={(event) => change({ gearbox: event.target.value as VehicleGearbox })}
              />
            </Field>
          </Half>
          {car ? (
            <Half>
              <Field label={t("vehicles.field.bodyType")} error={errorOf("bodyType")} showOptional={false}>
                <PickBox
                  value={details.bodyType}
                  placeholder={t("vehicles.field.choose")}
                  options={BODY_TYPES.map((value) => ({ value, label: t(`vehicles.body.${value}`) }))}
                  onChange={(event) => change({ bodyType: event.target.value as VehicleBodyType })}
                />
              </Field>
            </Half>
          ) : null}
          {car ? (
            <Half>
              <Field label={t("vehicles.field.seats")} showOptional={false}>
                <PickBox
                  value={details.seats}
                  options={SEAT_CHOICES.map((seats) => ({ value: String(seats), label: String(seats) }))}
                  onChange={(event) => change({ seats: event.target.value })}
                />
              </Field>
            </Half>
          ) : asksEngine(details) ? (
            <Half>
              <Field label={t("vehicles.field.engine")} error={errorOf("engine")} showOptional={false}>
                <TextBox
                  keyboardType="number-pad"
                  maxLength={4}
                  value={details.engine}
                  onChangeText={(engine) => change({ engine })}
                />
              </Field>
            </Half>
          ) : null}
        </Grid>
      </Panel>

      <Panel>
        <PanelTitle>{t("vehicles.field.features")}</PanelTitle>
        {car ? (
          <View>
            {CAR_FEATURES.map((feature) => (
              <CheckRow
                key={feature}
                label={t(`vehicles.feature.${feature}`)}
                on={details.features.includes(feature)}
                onChange={(on) =>
                  change({
                    features: on
                      ? [...details.features, feature]
                      : details.features.filter((item) => item !== feature),
                  })
                }
              />
            ))}
          </View>
        ) : (
          <Grid>
            <Half>
              <Field label={t("vehicles.field.helmets")} showOptional={false}>
                <PickBox
                  value={details.helmets}
                  options={HELMET_CHOICES.map((count) => ({ value: String(count), label: String(count) }))}
                  onChange={(event) => change({ helmets: event.target.value })}
                />
              </Field>
            </Half>
            {details.helmets === "0" ? null : (
              <Half>
                <Field label={t("vehicles.field.helmetSizes")} showOptional={false}>
                  <TextBox
                    value={details.helmetSizes}
                    placeholder="M, L"
                    maxLength={40}
                    onChangeText={(helmetSizes) => change({ helmetSizes })}
                  />
                </Field>
              </Half>
            )}
          </Grid>
        )}
      </Panel>

      {checked && Object.keys(errors).length > 0 ? (
        <Note tone="danger" alert>
          {t("vehicles.error.check")}
        </Note>
      ) : null}
      {failure ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(failure)}
        </Note>
      ) : null}
    </VehicleScreen>
  );
}
