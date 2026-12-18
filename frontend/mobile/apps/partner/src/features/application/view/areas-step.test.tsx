import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../i18n/catalogs";
import { AreasStep } from "./areas-step";

const mockUpdate = jest.fn();
const mockBlocked = jest.fn();
let mockDraft = {
  displayName: "",
  biography: "",
  experienceYears: 0,
  skillCodes: [] as string[],
  serviceVariantIds: [] as string[],
  serviceAreaIds: [] as string[],
  requestedPostalCodes: [] as string[],
  consents: [],
};
let mockAreas = [
  { id: "a1", name: "Mahbubnagar", postal_codes: ["509001"] },
  { id: "a2", name: "Shadnagar", postal_codes: ["509001", "509216"] },
  { id: "a3", name: "Gachibowli", postal_codes: ["500032"] },
];
let mockApplication: unknown = null;

const mockPosition = jest.fn();
const mockReverse = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({
  getCurrentPosition: () => mockPosition(),
  getApiClient: () => ({ POST: mockReverse, GET: jest.fn() }),
}));
jest.mock("./application-editor", () => ({
  useApplicationEditor: () => ({
    draft: mockDraft,
    update: mockUpdate,
    application: mockApplication,
    isReadOnly: false,
  }),
  useProceedDisabled: (blocked: boolean) => mockBlocked(blocked),
}));
jest.mock("../reference-queries", () => ({
  useApplicationReference: () => ({
    isPending: false,
    isError: false,
    refetch: jest.fn(),
    serviceAreas: mockAreas,
    skills: [],
  }),
}));

async function show() {
  return render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <QueryClientProvider client={new QueryClient()}>
        <AreasStep />
      </QueryClientProvider>
    </I18nProvider>,
  );
}

function ok(data: unknown) {
  return { data, response: { ok: true, headers: { get: () => null } } };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockApplication = null;
  mockAreas = [
    { id: "a1", name: "Mahbubnagar", postal_codes: ["509001"] },
    { id: "a2", name: "Shadnagar", postal_codes: ["509001", "509216"] },
    { id: "a3", name: "Gachibowli", postal_codes: ["500032"] },
  ];
  mockDraft = { ...mockDraft, serviceAreaIds: [], requestedPostalCodes: [] };
});

describe("Where you work", () => {
  it("previews the chosen distance and never sends area IDs", async () => {
    mockPosition.mockResolvedValueOnce({ coords: { latitude: 17.4, longitude: 78.3, accuracy: 20 } });
    mockReverse.mockResolvedValueOnce(ok({ postal_code: "500032", locality: "Gachibowli" }))
      .mockResolvedValueOnce(ok({ areas: ["Gachibowli", "Kondapur"], pending: false }));
    const screen = await show();
    expect(screen.queryByText("Gachibowli")).toBeNull();
    await fireEvent.press(screen.getByText("Find my area"));
    const distance = await screen.findByText("5 km");
    expect(mockUpdate).not.toHaveBeenCalled();
    await fireEvent.press(distance);
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith({
      workBase: { base_postal_code: "500032", base_latitude: "17.400000",
        base_longitude: "78.300000", travel_radius_km: 5 },
      requestedPostalCodes: [],
    }));
  });

  it("lets the partner request a missing PIN without GPS", async () => {
    const screen = await show();
    const input = screen.getByPlaceholderText("Search area or PIN code");
    await fireEvent.changeText(input, "500032");
    expect(screen.queryByText("Request PIN 500032")).toBeNull();
    await fireEvent.changeText(input, "500099");
    await fireEvent.press(screen.getByText("Request PIN 500099"));
    expect(mockUpdate).toHaveBeenCalledWith({ requestedPostalCodes: ["500099"] });
    expect(mockPosition).not.toHaveBeenCalled();
  });

  it("retains the saved areas for an existing draft", async () => {
    mockDraft.serviceAreaIds = ["a1"];
    const screen = await show();
    expect(screen.getByText(/saved areas stay active/)).toBeTruthy();
    expect(mockBlocked).toHaveBeenLastCalledWith(false);
  });
});
