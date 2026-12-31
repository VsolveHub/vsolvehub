import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "@vsolve/mobile-ui";
import { rentalFor } from "@vsolve/query/driving-licence";
import type { ReactNode } from "react";

import { LicenceStatusScreen, LicenceUploadScreen } from "./licence-screens";

const mockClient = { GET: jest.fn(), POST: jest.fn() };
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
const mockPick = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => mockClient }));
jest.mock("expo-router", () => ({ useRouter: () => mockRouter }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/features/catalog/category-artwork", () => ({ resolveImageUrl: () => null }));
jest.mock("./licence-photo", () => ({
  PhotoPermissionError: class extends Error {},
  pickPhoto: (source: string) => mockPick(source),
  phonePhoto: (photo: { type: string; size: number }) => ({
    contentType: photo.type,
    describe: () => Promise.resolve({ sizeBytes: photo.size, sha256: "a".repeat(64) }),
    put: () => Promise.resolve(),
  }),
}));

const LICENCE = "/api/v1/rentals/vehicles/licence";
const rental = rentalFor("creta", { day: "2027-01-14", time: "10:00", days: 2 });
const ok = (data: unknown) => ({ data, error: undefined, response: { status: 200, ok: true, headers: { get: () => null } } });
const status = (change: object = {}) => ({
  state: "MISSING",
  problem: null,
  message: "",
  needed_class: "LMV",
  minimum_age: 21,
  expires_on: null,
  vehicle: {
    id: "creta",
    title: "Hyundai Creta",
    kind: "CAR",
    fuel: "PETROL",
    gearbox: "AUTOMATIC",
    seats: 5,
    engine_cc: null,
    cover_url: "",
  },
  starts_at: rental.startsAt,
  days: 2,
  ...change,
});

let queries: QueryClient;
async function show(page: ReactNode) {
  queries = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={queries}>
      <ToastProvider>{page}</ToastProvider>
    </QueryClientProvider>,
  );
}
afterEach(() => queries.clear());

beforeEach(() => {
  jest.clearAllMocks();
  mockPick.mockResolvedValue({ uri: "file:///a.jpg", type: "image/jpeg", size: 10 });
  mockClient.GET.mockResolvedValue(ok(status()));
  mockClient.POST.mockImplementation((path: string, { body }: { body: { side?: string } }) =>
    Promise.resolve(
      path === LICENCE
        ? ok(status({ state: "ADDED" }))
        : ok({ photo_id: `id-${body.side}`, upload_url: "https://up.test", expires_at: "", max_bytes: 1 }),
    ),
  );
});

it("goes on to the payment as soon as the licence is added", async () => {
  mockClient.GET.mockResolvedValue(ok(status({ state: "ADDED" })));
  await show(<LicenceStatusScreen rental={rental} />);
  expect(await screen.findByText(/can’t take the vehicle without it/)).toBeTruthy();
  await fireEvent.press(await screen.findByRole("button", { name: "Continue booking" }));
  expect(mockRouter.push).toHaveBeenCalledWith(
    expect.stringContaining("/rentals/self-drive/checkout?vehicle=creta"),
  );
});

describe("adding a licence", () => {
  it("says what is missing and sends nothing", async () => {
    await show(<LicenceUploadScreen rental={rental} />);
    await fireEvent.press(await screen.findByRole("button", { name: "Save licence" }));
    expect(await screen.findByText("Add the front photo.")).toBeTruthy();
    expect(screen.getByText("Enter your date of birth.")).toBeTruthy();
    expect(mockClient.POST).not.toHaveBeenCalled();
  });

  it("sends both photos and the details for this rental", async () => {
    await show(<LicenceUploadScreen rental={rental} />);
    for (const [side, count] of [["front", 1], ["back", 2]] as const) {
      await fireEvent.press(await screen.findByRole("button", { name: `Add the ${side} photo` }));
      await fireEvent.press(await screen.findByRole("button", { name: "Take a photo" }));
      await waitFor(() => expect(screen.getAllByText("Photo added")).toHaveLength(count));
    }
    await fireEvent.changeText(screen.getByLabelText("Licence number"), "TS0920180002481");
    await fireEvent.changeText(screen.getByLabelText("Expiry date"), "31052032");
    await fireEvent.changeText(screen.getByLabelText("Date of birth"), "02031997");
    await fireEvent.press(screen.getByRole("button", { name: "Save licence" }));
    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith("/rentals/self-drive/licence/status"),
    );
    expect(mockClient.POST).toHaveBeenLastCalledWith(LICENCE, {
      body: {
        vehicle_id: "creta",
        starts_at: rental.startsAt,
        days: 2,
        front_id: "id-FRONT",
        back_id: "id-BACK",
        licence_number: "TS0920180002481",
        expires_on: "2032-05-31",
        date_of_birth: "1997-03-02",
      },
    });
  });
});

it("opens the form over an added licence only to change it", async () => {
  mockClient.GET.mockResolvedValue(ok(status({ state: "ADDED" })));
  await show(<LicenceUploadScreen rental={rental} changing />);
  expect(await screen.findByRole("button", { name: "Save licence" })).toBeTruthy();
  expect(mockRouter.replace).not.toHaveBeenCalled();
});

describe("the licence status", () => {
  it("lets a mistyped licence be changed, with the trip on screen", async () => {
    mockClient.GET.mockResolvedValue(ok(status({ state: "ADDED" })));
    await show(<LicenceStatusScreen rental={null} />);
    expect(await screen.findByText("Hyundai Creta")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Change licence" }));
    expect(mockRouter.push).toHaveBeenCalledWith(expect.stringContaining("&change=1"));
  });

  it("gives the reason and the way to add another", async () => {
    mockClient.GET.mockResolvedValue(ok(status({ state: "NOT_VALID", message: "It did not match." })));
    await show(<LicenceStatusScreen rental={null} />);
    expect(await screen.findByText("It did not match.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Add licence" }));
    expect(mockRouter.push).toHaveBeenCalledWith(
      expect.stringContaining("/rentals/self-drive/licence?vehicle=creta"),
    );
  });
});
