import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  VEHICLES_PATH,
  cardPage,
  hasLiveSwitch,
  stateKey,
  stateTone,
  vehicleLine,
  vehiclePath,
  type Vehicle,
} from "@vsolve/query/vehicle-listing";
import { useVehicleChanges } from "@vsolve/query/vehicle-listing-api";
import { getApiClient } from "@vsolve/mobile-core";
import { formatMoney, useT, useToast } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Banknote, CarFront, FileText, Images, MapPin, Trash2 } from "lucide-react-native";
import { useState } from "react";

import { safeBack } from "@/features/session/safe-back";

import {
  Action,
  Between,
  Note,
  Panel,
  RowLink,
  Rule,
  StateTag,
  SwitchRow,
  TextAction,
  VehicleHead,
  VehicleScreen,
  VehicleSheet,
} from "./vehicle-kit";

/** P18. Everything about one vehicle, each part on its own screen. */
export function VehicleEdit({ vehicle }: { vehicle: Vehicle }) {
  const t = useT();
  const router = useRouter();
  const { notify } = useToast();
  const { act, remove } = useVehicleChanges(getApiClient(), vehicle.id);
  const [asking, setAsking] = useState(false);
  // The switch waits for Save, as everything else on the listing does.
  const [live, setLive] = useState(vehicle.state === "LIVE");
  const changed = hasLiveSwitch(vehicle.state) && live !== (vehicle.state === "LIVE");
  const save = () => {
    if (!changed) {
      safeBack(router);
      return;
    }
    act.mutate(live ? "go-live" : "pause", {
      onSuccess: () => {
        notify(t("vehicles.saved"), "success");
        safeBack(router);
      },
    });
  };
  const go = (page: "details" | "papers" | "price") => vehiclePath(vehicle.id, page);

  return (
    <VehicleScreen
      title={t("vehicles.page.edit")}
      footer={<Action label={t("vehicles.save")} busy={act.isPending} onPress={save} />}
    >
      <Panel>
        <VehicleHead vehicle={vehicle} />
      </Panel>
      {vehicle.has_open_booking ? <Note tone="danger">{t("vehicles.edit.busy")}</Note> : null}
      <Panel>
        <RowLink
          first
          href={go("details")}
          icon={Images}
          title={t("vehicles.edit.photos")}
          detail={t("vehicles.photos.number", { count: vehicle.photos.length })}
        />
        <RowLink
          href={go("details")}
          icon={CarFront}
          title={t("vehicles.edit.details")}
          detail={vehicleLine(vehicle, t)}
        />
        <RowLink
          href={go("papers")}
          icon={FileText}
          title={t("vehicles.edit.papers")}
          detail={t("vehicles.edit.papersList")}
        />
        <RowLink
          href={go("price")}
          icon={Banknote}
          title={t("vehicles.edit.price")}
          detail={formatMoney(vehicle.daily_rate_paise)}
        />
        <RowLink
          href={go("price")}
          icon={MapPin}
          title={t("vehicles.edit.location")}
          detail={vehicle.pickup_area || vehicle.pickup_city}
        />
      </Panel>
      <Note>{t("vehicles.price.newOnly")}</Note>
      <Panel>
        {hasLiveSwitch(vehicle.state) ? (
          <SwitchRow label={t("vehicles.liveListing")} on={live} disabled={act.isPending} onChange={setLive} />
        ) : (
          <Between className="min-h-touch">
            <StateTag tone={stateTone(vehicle.state)} label={t(stateKey(vehicle.state))} />
            <TextAction
              label={t(`vehicles.card.action.${vehicle.state}`)}
              onPress={() => router.push(vehiclePath(vehicle.id, cardPage(vehicle) ?? "status") as never)}
            />
          </Between>
        )}
        <Rule />
        <TextAction
          icon={Trash2}
          tone="danger"
          label={t("vehicles.edit.delete")}
          disabled={vehicle.has_open_booking}
          onPress={() => {
            remove.reset();
            setAsking(true);
          }}
        />
      </Panel>
      {act.isError ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(act.error)}
        </Note>
      ) : null}

      <VehicleSheet
        open={asking}
        title={t("vehicles.delete.title")}
        onClose={() => {
          if (!remove.isPending) setAsking(false);
        }}
        footer={
          <>
            <TextAction
              label={t("vehicles.delete.keep")}
              disabled={remove.isPending}
              onPress={() => setAsking(false)}
            />
            <Action
              danger
              label={t("vehicles.delete.confirm")}
              busy={remove.isPending}
              onPress={() =>
                remove.mutate(undefined, {
                  onSuccess: () => {
                    setAsking(false);
                    notify(t("vehicles.delete.done"), "success");
                    router.replace(VEHICLES_PATH as never);
                  },
                })
              }
            />
          </>
        }
      >
        <Note tone="warning">{t("vehicles.delete.body")}</Note>
        {remove.isError ? (
          <Note tone="danger" alert>
            {friendlyErrorMessage(remove.error)}
          </Note>
        ) : null}
      </VehicleSheet>
    </VehicleScreen>
  );
}
