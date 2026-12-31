import { type VehiclePage as PageName } from "@vsolve/query/vehicle-listing";
import { useT } from "@vsolve/mobile-ui";

import { VehicleDetailsForm } from "./vehicle-details-form";
import { VehicleEdit } from "./vehicle-edit";
import { WithVehicle } from "./vehicle-kit";
import { VehiclePapers } from "./vehicle-papers";
import { VehiclePreview } from "./vehicle-preview";
import { VehiclePriceForm } from "./vehicle-price-form";
import { VehicleStatus } from "./vehicle-status";

const PAGES = {
  edit: VehicleEdit,
  details: VehicleDetailsForm,
  papers: VehiclePapers,
  price: VehiclePriceForm,
  preview: VehiclePreview,
  status: VehicleStatus,
} satisfies Record<PageName | "edit", unknown>;

export function VehiclePage({ vehicleId, page }: { vehicleId: string; page: PageName | "edit" }) {
  const t = useT();
  const Page = PAGES[page];
  return (
    <WithVehicle vehicleId={vehicleId} title={t(`vehicles.page.${page}`)}>
      {(vehicle) => <Page vehicle={vehicle} />}
    </WithVehicle>
  );
}
