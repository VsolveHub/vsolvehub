import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as ImagePicker from "expo-image-picker";

import type { StayProperty, StayTaxonomyVariant } from "../model";
import { addPartnerStayPropertyMedia, partnerStayPropertyAction } from "../queries";
import { updateSetupProperty, uploadConfigurationPhoto } from "../room-management-queries";
import { PropertyCard } from "./property-card";

jest.mock("../queries", () => ({
  partnerStayPropertyAction: jest.fn(),
  addPartnerStayPropertyMedia: jest.fn(async () => ({})),
  deletePartnerStayPropertyMedia: jest.fn(async () => undefined),
}));
jest.mock("../room-management-queries", () => ({
  refreshRooms: jest.fn(async () => undefined),
  updateSetupProperty: jest.fn(async () => ({})),
  uploadConfigurationPhoto: jest.fn(async () => ({ url: "https://cdn.test/gate.jpg" })),
}));
jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true, assets: null })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: null })),
}));

const live = {
  id: "property",
  title: "Lakeview",
  location_text: "Hyderabad",
  price_period: "MONTH",
  listing_status: "LIVE",
  moderation_status: "APPROVED",
  min_stay_nights: 1,
  house_rules: "",
  structured_fields: { wifi: true, tenant_preference: "FAMILY" },
  units: [{ id: "single", name: "Single Room", nightly_rate_paise: 850000, quantity: 2, available_count: 2 }],
  media: [],
} as unknown as StayProperty;

const variant = {
  id: "pg",
  amenity_options: [{ key: "wifi", label: "Wi-Fi" }],
} as unknown as StayTaxonomyVariant;

const photo = { uri: "file:///gate.jpg", width: 1200, height: 900, fileSize: 200_000 };

async function renderCard(property: StayProperty) {
  const handlers = { onManageRooms: jest.fn(), onVisitingHours: jest.fn() };
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <PropertyCard property={property} variant={variant} {...handlers} />
    </QueryClientProvider>,
  );
  return handlers;
}

async function openFromManage(item: string) {
  await fireEvent.press(screen.getByText("Manage"));
  await fireEvent.press(screen.getByText(item));
}

beforeEach(() => jest.clearAllMocks());

it("shows Rooms, and the other actions under Manage", async () => {
  const handlers = await renderCard(live);
  await fireEvent.press(screen.getByText("Rooms"));
  expect(handlers.onManageRooms).toHaveBeenCalledWith(live);
  expect(screen.queryByText("Edit details")).toBeNull();

  await fireEvent.press(screen.getByText("Manage"));
  expect(screen.getByText("Pause")).toBeTruthy();
  expect(screen.getByText("Building photos")).toBeTruthy();
  await fireEvent.press(screen.getByText("Visiting hours"));
  expect(handlers.onVisitingHours).toHaveBeenCalledWith(live);
});

it("opens Edit details inside the card with the website's fields, and closes it on Cancel", async () => {
  await renderCard(live);
  await openFromManage("Edit details");
  expect(screen.getByLabelText(/^Property name/).props.value).toBe("Lakeview");
  expect(screen.getByLabelText(/^Location/).props.value).toBe("Hyderabad");
  expect(screen.getByLabelText(/^House rules/)).toBeTruthy();
  // A monthly property is asked in months; the policy note is the website's.
  expect(screen.getByLabelText(/^Minimum stay \(months\)/).props.value).toBe("1");
  expect(screen.getByText("Cancellations follow the VSolve policy, so guests see the same rules everywhere.")).toBeTruthy();
  await fireEvent.press(screen.getByText("Cancel"));
  expect(screen.queryByLabelText(/^Property name/)).toBeNull();
});

it("saves the website's fields and keeps the saved 'Who can stay here?'", async () => {
  await renderCard(live);
  await openFromManage("Edit details");
  await fireEvent.changeText(screen.getByLabelText(/^House rules/), "  No smoking  ");
  await fireEvent.changeText(screen.getByLabelText(/^Minimum stay \(months\)/), "3");
  await fireEvent.press(screen.getByText("Save details"));
  await waitFor(() =>
    expect(updateSetupProperty).toHaveBeenCalledWith("property", {
      title: "Lakeview",
      location_text: "Hyderabad",
      description: "",
      house_rules: "No smoking",
      min_stay_nights: 3,
      structured_fields: { wifi: true, tenant_preference: "FAMILY" },
      custom_amenities: [],
    }),
  );
  await waitFor(() => expect(screen.queryByLabelText(/^Property name/)).toBeNull());
});

it("asks nights for a nightly property", async () => {
  await renderCard({ ...live, price_period: "NIGHT" } as StayProperty);
  await openFromManage("Edit details");
  expect(screen.getByLabelText(/^Minimum stay \(nights\)/)).toBeTruthy();
});

it("refuses a part month or an empty name", async () => {
  await renderCard(live);
  await openFromManage("Edit details");
  await fireEvent.changeText(screen.getByLabelText(/^Minimum stay \(months\)/), "1.5");
  await fireEvent.press(screen.getByText("Save details"));
  expect(screen.getByText("Minimum stay must be 1 month or more.")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(/^Property name/), " ");
  await fireEvent.press(screen.getByText("Save details"));
  expect(screen.getByText("The property needs a name.")).toBeTruthy();
  expect(updateSetupProperty).not.toHaveBeenCalled();
});

it("asks Camera or Gallery, and a camera photo is uploaded the moment it is taken", async () => {
  jest.mocked(ImagePicker.launchCameraAsync).mockResolvedValueOnce({ canceled: false, assets: [photo] } as never);
  await renderCard(live);
  await openFromManage("Building photos");
  expect(screen.getByText("JPEG, PNG or WebP, up to 10 MB each.")).toBeTruthy();

  await fireEvent.press(screen.getByText("Add photo"));
  expect(screen.getByText("Camera")).toBeTruthy();
  expect(screen.getByText("Gallery")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Take photo with camera"));

  await waitFor(() =>
    expect(addPartnerStayPropertyMedia).toHaveBeenCalledWith("property", { url: "https://cdn.test/gate.jpg", display_order: 0 }),
  );
  expect(uploadConfigurationPhoto).toHaveBeenCalledWith(photo);
  expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
});

it("lets the gallery pick several photos, up to the 8 a property can have", async () => {
  await renderCard(live);
  await openFromManage("Building photos");
  await fireEvent.press(screen.getByText("Add photo"));
  await fireEvent.press(screen.getByLabelText("Choose from photo library"));
  await waitFor(() =>
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(
      expect.objectContaining({ allowsMultipleSelection: true, selectionLimit: 8 }),
    ),
  );
  expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
});

it("explains a refused camera and offers the phone's settings", async () => {
  jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValueOnce({ granted: false } as never);
  await renderCard(live);
  await openFromManage("Building photos");
  await fireEvent.press(screen.getByText("Add photo"));
  await fireEvent.press(screen.getByLabelText("Take photo with camera"));
  expect(await screen.findByText("Camera or photo access is off. Allow it in settings, then try again.")).toBeTruthy();
  expect(screen.getByText("Open settings")).toBeTruthy();
  expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
});

it("pauses from the menu", async () => {
  jest.mocked(partnerStayPropertyAction).mockResolvedValue(live);
  await renderCard(live);
  await openFromManage("Pause");
  expect(partnerStayPropertyAction).toHaveBeenCalledWith("property", "pause");
});

it("offers only Restore on an archived property", async () => {
  await renderCard({ ...live, listing_status: "ARCHIVED" } as StayProperty);
  expect(screen.getByText("Restore")).toBeTruthy();
  expect(screen.queryByText("Manage")).toBeNull();
});

it("opens a photo full screen with its counter and closes it again", async () => {
  const media = [
    { id: "a", url: "https://x/a.jpg", display_order: 0 },
    { id: "b", url: "https://x/b.jpg", display_order: 1 },
  ];
  await renderCard({ ...live, media } as unknown as StayProperty);
  await fireEvent.press(screen.getByLabelText("Open photo 1 of 2 full screen"));
  expect(screen.getByLabelText("Close photos")).toBeTruthy();
  expect(screen.getAllByText("1 / 2").length).toBeGreaterThan(0);
  await fireEvent.press(screen.getByLabelText("Show photo 2"));
  expect(screen.getAllByText("2 / 2").length).toBeGreaterThan(0);
});
