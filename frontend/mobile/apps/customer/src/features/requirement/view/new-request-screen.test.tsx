import { fireEvent, render, waitFor } from "@testing-library/react-native";

import { NewRequestScreen } from "./new-request-screen";

/**
 * The request flow takes its steps from the catalogue, like the website.
 *
 * Regression: a project (A5) service that publishes no questions — every "priced on site"
 * service in production — used to open a free-text screen with no address or date and a
 * hardcoded "Free visits" badge. The server refuses to send a request without an address and
 * a date, and the visit plan is charged when a professional confirms. It now opens on
 * "Where and when · 1 of 2", exactly as on the website.
 */

type MockVariant = {
  id: string;
  name: string;
  fulfilment_archetype: string;
  questions: unknown[];
};

let mockServiceState: {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  data?: { slug: string; name: string; requirement_variants: MockVariant[] };
};

const mockReplace = jest.fn();
const mockCreate = jest.fn();
const mockSave = jest.fn();
const mockSubmit = jest.fn();
let mockServiceable = true;

function mockMutation(mutateAsync: jest.Mock) {
  return { mutateAsync, mutate: jest.fn(), reset: jest.fn(), isPending: false, error: null };
}

jest.mock("expo-router", () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => ({}),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/features/catalog/client-queries", () => ({
  useServiceDetail: () => ({ ...mockServiceState, refetch: jest.fn() }),
}));

jest.mock("@/features/addresses/queries", () => {
  const addresses = [
    {
      id: "addr-1",
      label: "Home",
      line1: "12 Lake Road",
      locality: "Gopanpalle",
      city: "Hyderabad",
      postal_code: "500032",
      is_default: true,
    },
  ];
  return {
    useAddresses: () => ({ data: addresses, isPending: false, refetch: jest.fn() }),
    preferredAddressId: (list: { id: string; is_default: boolean }[], selected: string | null) =>
      selected ?? list.find((address) => address.is_default)?.id ?? list[0]?.id ?? null,
  };
});

jest.mock("@/features/booking/queries", () => ({
  useServiceability: () => ({ data: { is_serviceable: mockServiceable } }),
}));

jest.mock("@/features/crew/view/crew-address-picker", () => ({
  CrewAddressPicker: () => null,
}));

jest.mock("@/features/requirement/queries", () => ({
  existingDraftId: () => null,
  isDraftUnusable: () => false,
  isRequirementExpired: () => false,
  isSubmitInProgress: () => false,
  useMyRequests: () => ({ data: [], isPending: false, refetch: jest.fn() }),
  useRequirement: () => ({ data: undefined }),
  useProbableDuplicates: () => ({ data: [] }),
  useCreateRequirement: () => mockMutation(mockCreate),
  useSaveRequirement: () => mockMutation(mockSave),
  useSubmitRequirement: () => mockMutation(mockSubmit),
}));

jest.mock("@/features/access/queries", () => ({
  useVisitPlan: (requirementId: string | null) => ({
    isPending: false,
    isError: false,
    error: null,
    refetch: jest.fn(),
    data:
      requirementId === null
        ? undefined
        : {
            plan: null,
            available_tiers: [
              { plan_size: 1, price_paise: 4900 },
              { plan_size: 2, price_paise: 9900 },
              { plan_size: 3, price_paise: 19900 },
            ],
          },
  }),
  useCustomerVisitSlotGrid: () => ({
    isPending: false,
    error: null,
    refetch: jest.fn(),
    data: {
      server_now: "2026-11-28T04:00:00Z",
      visit_duration_minutes: 60,
      turnaround_minutes: 30,
      availability_is_preliminary: false,
      timezone: "Asia/Kolkata",
      days: [
        {
          date: "2026-11-29",
          is_today: false,
          slots: [
            {
              id: "signed-a",
              starts_at: "2026-11-29T04:30:00Z",
              ends_at: "2026-11-29T05:30:00Z",
              is_available: true,
              unavailable_reason: null,
            },
          ],
        },
      ],
    },
  }),
  useChooseVisitPlan: () => mockMutation(jest.fn()),
  useChooseCustomerVisitSlots: () => mockMutation(jest.fn()),
}));

const VISIT_FIRST_VARIANT: MockVariant = {
  id: "variant-a5",
  name: "Furniture, priced on site",
  fulfilment_archetype: "A5_CUSTOM_PROJECT",
  questions: [],
};

const QUESTION_VARIANT: MockVariant = {
  ...VISIT_FIRST_VARIANT,
  questions: [
    {
      id: "q-1",
      code: "furniture_type",
      prompt: "What are we building?",
      help_text: "",
      kind: "SINGLE_CHOICE",
      is_required: true,
      validation_rules: {},
      options: [
        { id: "o-1", code: "wardrobe", label: "Wardrobe", description: "" },
        { id: "o-2", code: "tv-unit", label: "TV unit", description: "" },
      ],
    },
  ],
};

function service(variants: MockVariant[]) {
  return {
    isPending: false,
    isError: false,
    error: null,
    data: {
      slug: "custom-furniture-work",
      name: "Custom furniture & woodwork",
      requirement_variants: variants,
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockServiceable = true;
});

test("a service with no questions opens on Where and when, step 1 of 2", async () => {
  mockServiceState = service([VISIT_FIRST_VARIANT]);
  const view = await render(<NewRequestScreen serviceSlug="custom-furniture-work" />);

  // The website's phone header: the service as the title, "1 of 2", and the screen's own heading.
  expect(view.getByText("Custom furniture & woodwork")).toBeTruthy();
  expect(view.getByText("1 of 2")).toBeTruthy();
  expect(view.getByText("Where and when")).toBeTruthy();
  expect(view.getByText("The site")).toBeTruthy();
  expect(view.getByText("Gopanpalle — 500032")).toBeTruthy();
  expect(view.getByText("When should the pro come?")).toBeTruthy();
  expect(view.getByText("A pro visits, measures and quotes in writing. Nothing to fill.")).toBeTruthy();
  expect(view.queryByText("Job description *")).toBeNull();
  expect(view.queryByText("Free visits")).toBeNull();
});

test("a service with questions walks all three steps, starting with the question", async () => {
  mockServiceState = service([QUESTION_VARIANT]);
  const view = await render(<NewRequestScreen serviceSlug="custom-furniture-work" />);

  expect(view.getByText("1 of 3")).toBeTruthy();
  expect(view.getByText("What needs doing?")).toBeTruthy();
  expect(view.getByText("What are we building?")).toBeTruthy();
  expect(view.getByText("Wardrobe")).toBeTruthy();
});

test("a service with no workforce or project variant says so before anything is filled in", async () => {
  mockServiceState = service([{ ...VISIT_FIRST_VARIANT, fulfilment_archetype: "A1_TASK_VISIT" }]);
  const view = await render(<NewRequestScreen serviceSlug="custom-furniture-work" />);

  expect(view.getByText("We do not take requests for this yet")).toBeTruthy();
});

test("a service that fails to load says so instead of showing a form", async () => {
  mockServiceState = { isPending: false, isError: true, error: new Error("offline") };
  const view = await render(<NewRequestScreen serviceSlug="custom-furniture-work" />);

  expect(view.getByText("We could not load this service")).toBeTruthy();
});

test("Where and when saves the address and date, then offers the server's prices and visit times", async () => {
  mockServiceState = service([VISIT_FIRST_VARIANT]);
  mockCreate.mockResolvedValue({
    id: "req-1",
    status: "DRAFT",
    inferred_lifecycle: "A5_CUSTOM_PROJECT",
  });
  mockSave.mockResolvedValue({ id: "req-1", status: "DRAFT" });

  const view = await render(<NewRequestScreen serviceSlug="custom-furniture-work" />);

  // Continue waits for a date; the address is the Customer's default. The date is picked in the
  // website's sheet: open the row, tap a day, "Use this date".
  await fireEvent.press(view.getByText("When should the pro come?"));
  await fireEvent.press(
    view
      .getAllByRole("radio")
      .find((element) => String(element.props.accessibilityLabel ?? "").startsWith("Today"))!,
  );
  await fireEvent.press(view.getByText("Use this date"));
  await fireEvent.press(view.getByText("Continue →"));

  await waitFor(() => {
    expect(mockCreate).toHaveBeenCalledWith({
      variantId: "variant-a5",
      answers: {},
      language: "en-IN",
    });
  });
  await waitFor(() => {
    expect(mockSave).toHaveBeenCalledWith(
      expect.objectContaining({ requirementId: "req-1", addressId: "addr-1" }),
    );
  });
  await waitFor(() => {
    expect(view.getByText("Choose visits & send")).toBeTruthy();
  });

  // The plan's prices are the server's; nothing on the screen calls the visits free.
  expect(view.getByText("How many estimates do you want?")).toBeTruthy();
  expect(view.getByText("₹99")).toBeTruthy();
  expect(view.queryByText("Free visits")).toBeNull();
  expect(view.getByText("Free to send. ₹99 only when a pro confirms a time.")).toBeTruthy();

  // One time per professional, from the server's grid, before anything can be sent.
  expect(view.getByText("Choose each visit time")).toBeTruthy();
  expect(view.getByText("2 of 2")).toBeTruthy();
  await fireEvent.press(view.getByText("Send a request"));
  expect(mockSubmit).not.toHaveBeenCalled();
});

const TIME_BLOCK_VARIANT: MockVariant = {
  id: "variant-a3",
  name: "Crew by the day",
  fulfilment_archetype: "A3_TIME_BLOCK",
  questions: [],
};

test("a sent request opens its own page straight away, as on the website", async () => {
  mockServiceState = service([TIME_BLOCK_VARIANT]);
  mockCreate.mockResolvedValue({
    id: "req-9",
    status: "DRAFT",
    inferred_lifecycle: "A3_TIME_BLOCK",
  });
  mockSave.mockResolvedValue({ id: "req-9", status: "DRAFT" });
  mockSubmit.mockResolvedValue({
    id: "req-9",
    is_free: true,
    quote_delivery_deadline_at: "2026-12-27T04:00:00Z",
  });

  const view = await render(<NewRequestScreen serviceSlug="custom-furniture-work" />);

  await fireEvent.press(view.getByText("Ready to start"));
  await fireEvent.press(
    view
      .getAllByRole("radio")
      .find((element) => String(element.props.accessibilityLabel ?? "").startsWith("Today"))!,
  );
  await fireEvent.press(view.getByText("Use this date"));
  await fireEvent.press(view.getByText("Continue →"));
  await waitFor(() => {
    expect(view.getByText("Send a request")).toBeTruthy();
  });

  await fireEvent.press(view.getByText("Send a request"));

  await waitFor(() => {
    expect(mockSubmit).toHaveBeenCalledWith({ requirementId: "req-9", allowDuplicate: false });
  });
  await waitFor(() => {
    expect(mockReplace).toHaveBeenCalledWith("/requests/req-9");
  });
  // No in-between "sent" page, and no promise about money the request page does not make.
  expect(view.queryByText("Your request is with us")).toBeNull();
  expect(view.queryByText("Follow this request")).toBeNull();
});

test("an address Django does not cover stops Continue on Where and when", async () => {
  mockServiceState = service([VISIT_FIRST_VARIANT]);
  mockServiceable = false;
  const view = await render(<NewRequestScreen serviceSlug="custom-furniture-work" />);

  await fireEvent.press(view.getByText("When should the pro come?"));
  await fireEvent.press(
    view
      .getAllByRole("radio")
      .find((element) => String(element.props.accessibilityLabel ?? "").startsWith("Today"))!,
  );
  await fireEvent.press(view.getByText("Use this date"));
  await fireEvent.press(view.getByText("Continue →"));

  expect(mockCreate).not.toHaveBeenCalled();
  expect(view.queryByText("Choose visits & send")).toBeNull();
});
