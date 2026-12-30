import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render as renderBare } from "@testing-library/react-native";
import { router } from "expo-router";
import type { ReactElement } from "react";

import { OwnerAlertsScreen } from "./alerts-screen";
import { OwnerCarScreen } from "./car-screen";
import { dayOf, expiring } from "./model";
import { OwnerDocumentsStep, OwnerPapersScreen, OwnerReview, isOwnerReview } from "./papers";
import { OwnerPayoutScreen } from "./payout-screen";

const mockState: Record<string, unknown> = {};
const mockRead = jest.fn();
const mockRefetch = jest.fn();
const mockPickImage = jest.fn();
const mockUpload = jest.fn();
const mockSave = jest.fn();
const mockSaveCar = jest.fn();

const mockQuery = (key: string) => ({
  data: mockState[key], error: null, isPending: false, isError: false, isRefetching: false, refetch: mockRefetch,
});
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: jest.fn(), photoTypeOf: async () => null }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: () => mockPickImage(),
}));
jest.mock("@/features/support/contact", () => ({ openSupportCall: jest.fn(), openSupportWhatsApp: jest.fn() }));
jest.mock("@/features/application/queries", () => ({ usePartnerApplication: () => mockQuery("application") }));
jest.mock("@/features/application/upload-queries", () => ({
  UploadFailure: class extends Error {},
  usePartnerDocumentAccess: () => ({ mutateAsync: jest.fn() }),
  useUploadDocument: () => ({ isPending: false, mutateAsync: mockUpload }),
}));
jest.mock("@/features/notifications/queries", () => ({
  useNotificationFeed: () => mockQuery("feed"),
  useMarkNotificationRead: () => ({ isError: false, mutate: mockRead }),
}));
jest.mock("@/features/profile/queries", () => ({ usePartnerProfile: () => ({ data: { display_name: "Arjun Mehta" } }) }));
jest.mock("@/features/earnings/queries", () => ({
  usePartnerPayoutAccount: () => mockQuery("account"),
  useSubmitPayoutAccount: () => ({ isPending: false, isError: false, error: null, mutateAsync: mockSave }),
}));
jest.mock("./api", () => ({ ownerKeys: { home: ["home"] }, useDriverHome: () => mockQuery("home"), useSaveCar: () => ({ isPending: false, isError: false, mutate: mockSaveCar }) }));

const render = (screen: ReactElement) =>
  renderBare(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } })}>{screen}</QueryClientProvider>);

const KINDS = ["GOVERNMENT_ID", "DRIVING_LICENCE", "VEHICLE_RC", "VEHICLE_INSURANCE", "CAR_PHOTO"];
const paper = (kind: string, over: object = {}) => ({
  id: kind, kind, version: 1, status: "APPROVED", scan_status: "CLEAN", content_type: "application/pdf", can_replace: false, review_reason: "", ...over,
});
const application = (over: object = {}) =>
  ({ track: "SHARED_DRIVER", status: "DRAFT", version: 3, documents: [], required_document_kinds: KINDS, offered_document_kinds: KINDS, ...over }) as never;
const inDays = (days: number) => dayOf(Date.now() + days * 86_400_000);

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(mockState, {
    account: null,
    application: application(),
    feed: { results: [], next: null },
    home: { papers: [], waiting_people: 0, next_ride: null, car: { make_model: "Honda City", registration_number: "TS09EF3401" } },
  });
});

test("joining asks for each paper, then goes on to the car", async () => {
  const view = await render(<OwnerDocumentsStep application={application()} />);
  for (const text of ["Step 1 of 3", "Government ID", "Driving licence", "Registration certificate", "Motor insurance"]) {
    expect(view.getByText(text)).toBeTruthy();
  }
  expect(view.queryByText("Car photo")).toBeNull();
  await fireEvent.press(view.getByRole("button", { name: "Car details" }));
  expect(router.push).toHaveBeenCalledWith("/shared-rides/car");
});

test("only a car owner's sent application is under review, and its status can be checked", async () => {
  expect(isOwnerReview(application())).toBe(false);
  expect(isOwnerReview(application({ status: "SUBMITTED" }))).toBe(true);
  expect(isOwnerReview(application({ status: "SUBMITTED", track: "SERVICES" }))).toBe(false);

  const view = await render(<OwnerReview application={application({ status: "UNDER_REVIEW" })} />);
  expect(view.getByText("Under review")).toBeTruthy();
  expect(view.queryByText("Update required")).toBeNull();
  await fireEvent.press(view.getByRole("button", { name: "Check status" }));
  expect(mockRefetch).toHaveBeenCalled();
});

test("once approved, the owner is sent to add a payout account", async () => {
  const view = await render(<OwnerReview application={application({ status: "APPROVED" })} />);
  expect(view.getByText("You’re approved")).toBeTruthy();
  await fireEvent.press(view.getByRole("button", { name: "Add payout account" }));
  expect(router.push).toHaveBeenCalledWith("/shared-rides/payout");
});

test("the car cannot be sent without its photo", async () => {
  const car = { make_model: "Honda City", colour: "Blue", registration_number: "TS09EF3401", passenger_seats: 4, has_ac: true, wants_women_only: false, terms_accepted: true };
  mockState.home = { ...(mockState.home as object), is_approved: false, car };
  const view = await render(<OwnerCarScreen />);
  expect(view.getByText("Show the full vehicle and number plate")).toBeTruthy();
  expect(view.getByRole("button", { name: "Submit application" })).toBeDisabled();
  await view.unmount();

  mockState.application = application({ documents: [paper("CAR_PHOTO", { can_replace: true })] });
  const ready = await render(<OwnerCarScreen />);
  await fireEvent.press(ready.getByRole("button", { name: "Submit application" }));
  expect(mockSaveCar).toHaveBeenCalled();
});

test("an expired paper pauses new rides, and says its last day", async () => {
  mockState.home = { ...(mockState.home as object), papers: [{ kind: "VEHICLE_INSURANCE", expires_on: "2026-01-18", status: "APPROVED" }] };
  const view = await render(<OwnerPapersScreen />);
  for (const text of ["Account paused", "Update your insurance to post new rides.", "18 Jan 2026"]) expect(view.getByText(text)).toBeTruthy();
});

test("a paper sent back during the review can be sent again", async () => {
  const documents = [paper("VEHICLE_RC", { status: "REJECTED", can_replace: true })];
  const view = await render(<OwnerReview application={application({ status: "UNDER_REVIEW", documents })} />);
  expect(view.getByText("Update required")).toBeTruthy();
  await fireEvent.press(view.getByRole("button", { name: "Update registration certificate" }));
  expect(router.push).toHaveBeenCalledWith("/apply/documents");
});

test("insurance running out is renewed only when Submit is pressed", async () => {
  mockState.application = application({ status: "APPROVED", documents: [paper("VEHICLE_INSURANCE", { can_replace: true })] });
  mockState.home = { ...(mockState.home as object), papers: [{ kind: "VEHICLE_INSURANCE", expires_on: inDays(5), status: "APPROVED" }] };
  mockPickImage.mockResolvedValue({ canceled: false, assets: [{ uri: "file://p.jpg", fileName: "p.jpg", fileSize: 1000, mimeType: "image/jpeg" }] });
  const view = await render(<OwnerPapersScreen />);
  expect(view.getByText("Insurance expires soon")).toBeTruthy();
  expect(view.getByText("Renew within 5 days to keep offering rides.")).toBeTruthy();
  await fireEvent.press(view.getByText("Renewed insurance"));
  await fireEvent.press(view.getByText("Choose from photo library"));
  expect(await view.findByText("Ready to send")).toBeTruthy();
  expect(mockUpload).not.toHaveBeenCalled();
  await fireEvent.press(view.getByRole("button", { name: "Submit for review" }));
  expect(mockUpload).toHaveBeenCalledWith(expect.objectContaining({ kind: "VEHICLE_INSURANCE", expectedVersion: 3 }));
});

test("with nothing running out the papers are listed, without a Submit button", async () => {
  mockState.application = application({ status: "APPROVED", documents: KINDS.map((kind) => paper(kind)) });
  const view = await render(<OwnerPapersScreen />);
  expect(view.getAllByText("Approved")).toHaveLength(5);
  expect(view.queryByRole("button", { name: "Submit for review" })).toBeNull();
});

test("an alert opens its ride and is marked read", async () => {
  mockState.feed = {
    next: null,
    results: [{ id: "n1", purpose: "shared_trips.shared_request_received", title: "Meena wants 2 seats", body: "Reply soon.", target: { kind: "SHARED_RIDE", id: "r1" }, created_at: "2027-01-01T00:00:00Z", read_at: null }],
  };
  const view = await render(<OwnerAlertsScreen />);
  await fireEvent.press(view.getByText("Meena wants 2 seats"));
  expect(mockRead).toHaveBeenCalledWith({ notificationId: "n1" });
  expect(router.push).toHaveBeenCalledWith("/shared-rides/ride/r1");
  await fireEvent.press(view.getByText("Mark all read"));
  expect(mockRead).toHaveBeenCalledWith({ all: true });
  await view.unmount();

  mockState.feed = { next: null, results: [] };
  const clear = await render(<OwnerAlertsScreen />);
  expect(clear.getByText("All read")).toBeTruthy();
});

test("the payout page checks the bank details before saving", async () => {
  const view = await render(<OwnerPayoutScreen />);
  expect(view.getByText("Where should we pay you?")).toBeTruthy();
  expect(view.getByText("Step 3 of 3")).toBeTruthy();
  await fireEvent.press(view.getByRole("button", { name: "Save payout account" }));
  expect(mockSave).not.toHaveBeenCalled();
});

test("the paper that runs out first is named, once it is within 30 days", () => {
  const licence = { kind: "DRIVING_LICENCE", expires_on: inDays(20) };
  expect(expiring([licence, { kind: "VEHICLE_INSURANCE", expires_on: inDays(5) }])).toMatchObject({ kind: "VEHICLE_INSURANCE", days: 5 });
  expect(expiring([{ ...licence, expires_on: inDays(31) }, { kind: "VEHICLE_INSURANCE", expires_on: null }])).toBeNull();
});
