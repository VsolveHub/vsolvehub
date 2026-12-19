import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";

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
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  await render(
    <QueryClientProvider client={client}>
      <PropertyCard property={property} variant={variant} {...handlers} />
    </QueryClientProvider>,
  );
  return handlers;
}

async function openFromManage(item: string) {
  await fireEvent.press(screen.getByText("Manage"));
  await fireEvent.press(screen.getByText(item));
}

async function pickAfterIOSSheetDismisses(label: string) {
  const os = jest.replaceProperty(Platform, "OS", "ios");
  try {
    const [sheet] = screen.container.queryAll(
      (node) => node.props.animationType === "slide" && typeof node.props.onDismiss === "function",
    );
    expect(sheet).toBeDefined();
    await fireEvent.press(screen.getByLabelText(label));
    expect(ImagePicker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
    expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
    await act(async () => {
      sheet!.props.onDismiss();
      // A duplicate callback must not open a second system picker.
      sheet!.props.onDismiss();
    });
  } finally {
    os.restore();
  }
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
  expect(screen.getByText("Save visiting hours")).toBeTruthy();
  expect(handlers.onVisitingHours).not.toHaveBeenCalled();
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
  await renderCard({ ...live, is_featured: true, address: "Flat 101" });
  expect(screen.getByText("Featured")).toBeTruthy();
  await openFromManage("Edit details");
  const address = screen.getByLabelText(/^Full address/);
  expect(address.props.value).toBe("Flat 101");
  await fireEvent.changeText(address, "  Flat 102  ");
  await fireEvent.changeText(screen.getByLabelText(/^House rules/), "  No smoking  ");
  await fireEvent.changeText(screen.getByLabelText(/^Minimum stay \(months\)/), "3");
  await fireEvent.press(screen.getByText("Save details"));
  await waitFor(() =>
    expect(updateSetupProperty).toHaveBeenCalledWith("property", {
      title: "Lakeview",
      location_text: "Hyderabad",
      address: "Flat 102",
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
  await pickAfterIOSSheetDismisses("Take photo with camera");

  await waitFor(() =>
    expect(addPartnerStayPropertyMedia).toHaveBeenCalledWith("property", { url: "https://cdn.test/gate.jpg", display_order: 0 }),
  );
  expect(uploadConfigurationPhoto).toHaveBeenCalledWith(photo);
  expect(ImagePicker.launchCameraAsync).toHaveBeenCalledTimes(1);
  expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
});

it("lets the gallery pick several photos, up to the 8 a property can have", async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({ canceled: false, assets: [photo] } as never);
  await renderCard(live);
  await openFromManage("Building photos");
  await fireEvent.press(screen.getByText("Add photo"));
  await pickAfterIOSSheetDismisses("Choose from photo library");
  await waitFor(() =>
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(
      expect.objectContaining({ allowsMultipleSelection: true, selectionLimit: 8 }),
    ),
  );
  expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
  expect(uploadConfigurationPhoto).toHaveBeenCalledWith(photo);
  expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
});

it("explains a refused camera and offers the phone's settings", async () => {
  jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValueOnce({ granted: false } as never);
  await renderCard(live);
  await openFromManage("Building photos");
  await fireEvent.press(screen.getByText("Add photo"));
  await pickAfterIOSSheetDismisses("Take photo with camera");
  expect(await screen.findByText("Camera or photo access is off. Allow it in settings, then try again.")).toBeTruthy();
  expect(screen.getByText("Open settings")).toBeTruthy();
  expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
});

it("allows another photo attempt after the iOS picker is cancelled", async () => {
  await renderCard(live);
  await openFromManage("Building photos");
  await fireEvent.press(screen.getByText("Add photo"));
  await pickAfterIOSSheetDismisses("Choose from photo library");
  expect(uploadConfigurationPhoto).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByText("Add photo"));
  expect(screen.getByLabelText("Take photo with camera")).toBeTruthy();
  expect(screen.getByLabelText("Choose from photo library")).toBeTruthy();
});

it.each([
  ["Take photo with camera", ImagePicker.launchCameraAsync],
  ["Choose from photo library", ImagePicker.launchImageLibraryAsync],
] as const)("starts the Android picker directly for %s and uploads the selected file", async (label, launch) => {
  const os = jest.replaceProperty(Platform, "OS", "android");
  try {
    const asset = { ...photo, fileSize: 15_000_000 };
    jest.mocked(launch).mockResolvedValueOnce({ canceled: false, assets: [asset] });
    await renderCard(live);
    await openFromManage("Building photos");
    await fireEvent.press(screen.getByText("Add photo"));
    await fireEvent.press(screen.getByLabelText(label));
    await waitFor(() => expect(uploadConfigurationPhoto).toHaveBeenCalledWith(asset));
    expect(launch).toHaveBeenCalledTimes(1);
    expect(addPartnerStayPropertyMedia).toHaveBeenCalledWith("property", expect.objectContaining({ url: "https://cdn.test/gate.jpg" }));
  } finally {
    os.restore();
  }
});

it("pauses from the menu", async () => {
  jest.mocked(partnerStayPropertyAction).mockResolvedValue(live);
  await renderCard(live);
  await openFromManage("Pause");
  expect(partnerStayPropertyAction).toHaveBeenCalledWith("property", "pause");
});

it("shares contact through the checkbox and sends the same action as the website", async () => {
  jest.mocked(partnerStayPropertyAction).mockResolvedValue(live);
  await renderCard(live);
  const checkbox = screen.getByRole("checkbox");
  expect(checkbox.props.accessibilityState.checked).toBe(false);
  await fireEvent.press(checkbox);
  expect(partnerStayPropertyAction).toHaveBeenCalledWith("property", "share-contact");
});

it("does not offer withdrawing contact consent once the owner agreed", async () => {
  await renderCard({...live, contact_consent_at:"2026-12-01T00:00:00Z"});
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(partnerStayPropertyAction).not.toHaveBeenCalled();
});

it.each([
  { ...live, listing_status: "ARCHIVED" },
  { ...live, moderation_status: "DRAFT" },
])("does not ask for consent on archived or unapproved cards", async (property) => {
  await renderCard(property as StayProperty);
  expect(screen.queryByRole("checkbox")).toBeNull();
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
