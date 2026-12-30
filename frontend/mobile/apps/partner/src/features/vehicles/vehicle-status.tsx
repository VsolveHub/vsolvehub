import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  VEHICLES_PATH,
  canSubmit,
  nextPage,
  paperProblem,
  vehiclePath,
  type Vehicle,
  type VehicleState,
} from "@vsolve/query/vehicle-listing";
import { useVehicleChanges } from "@vsolve/query/vehicle-listing-api";
import { getApiClient } from "@vsolve/mobile-core";
import { useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Camera, Check, CircleAlert, Clock3, FileText, type LucideIcon } from "lucide-react-native";

import { Action, CarPhoto, Note, Panel, Result, RowLink, VehicleHead, VehicleScreen } from "./vehicle-kit";

const LOOKS: Record<VehicleState, { copy: string; body?: string; icon: LucideIcon; tone: "good" | "info" | "warn" | "bad" }> = {
  DRAFT: { copy: "draft", icon: FileText, tone: "info" },
  IN_REVIEW: { copy: "review", icon: Clock3, tone: "info" },
  LIVE: { copy: "approved", icon: Check, tone: "good" },
  PAUSED: { copy: "approved", body: "vehicles.status.paused.body", icon: Check, tone: "good" },
  CHANGES_NEEDED: { copy: "changes", icon: CircleAlert, tone: "bad" },
  PAPERS_EXPIRED: { copy: "hidden", icon: FileText, tone: "warn" },
};

/** P17. Where the listing stands, and the one thing to do next. */
export function VehicleStatus({ vehicle }: { vehicle: Vehicle }) {
  const t = useT();
  const router = useRouter();
  const { act } = useVehicleChanges(getApiClient(), vehicle.id);
  const { state } = vehicle;
  const look = LOOKS[state];
  const papers = vehicle.papers.filter((paper) => paperProblem(paper) !== null);

  const next: Partial<Record<VehicleState, { href: string; label: string }>> = {
    DRAFT: { href: vehiclePath(vehicle.id, nextPage(vehicle)), label: "vehicles.card.action.DRAFT" },
    LIVE: { href: vehiclePath(vehicle.id, "preview"), label: "vehicles.status.view" },
    PAUSED: { href: vehiclePath(vehicle.id, "preview"), label: "vehicles.status.view" },
    PAPERS_EXPIRED: { href: vehiclePath(vehicle.id, "papers"), label: "vehicles.status.papers" },
  };
  const { href, label } = next[state] ?? { href: VEHICLES_PATH, label: "vehicles.status.mine" };

  return (
    <VehicleScreen
      title={t("vehicles.page.status")}
      footer={
        state === "CHANGES_NEEDED" ? (
          <Action
            label={t("vehicles.status.resubmit")}
            disabled={!canSubmit(vehicle)}
            busy={act.isPending}
            onPress={() => act.mutate("submit")}
          />
        ) : (
          <Action
            label={t(label)}
            onPress={() => (href === VEHICLES_PATH ? router.replace(href as never) : router.push(href as never))}
          />
        )
      }
    >
      <Result
        icon={look.icon}
        tone={look.tone}
        title={t(`vehicles.status.${look.copy}.title`)}
        detail={t(look.body ?? `vehicles.status.${look.copy}.body`)}
      />
      <Panel>
        <CarPhoto full url={vehicle.photos[0]?.url ?? null} />
        <VehicleHead vehicle={vehicle} />
      </Panel>
      {state === "CHANGES_NEEDED" ? (
        <>
          {vehicle.reason ? (
            <Note tone="danger" title={t("vehicles.status.fromOperations")}>
              {vehicle.reason}
            </Note>
          ) : null}
          <Panel>
            <RowLink
              first
              href={vehiclePath(vehicle.id, "details")}
              icon={Camera}
              title={t("vehicles.page.details")}
              detail={vehicle.registration_number}
            />
            <RowLink
              href={vehiclePath(vehicle.id, "papers")}
              icon={FileText}
              title={t("vehicles.page.papers")}
              detail={
                papers.length > 0
                  ? papers.map((paper) => t(`vehicles.paper.name.${paper.kind}`)).join(", ")
                  : t("vehicles.edit.papersList")
              }
            />
          </Panel>
        </>
      ) : null}
      {act.isError ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(act.error)}
        </Note>
      ) : null}
    </VehicleScreen>
  );
}
