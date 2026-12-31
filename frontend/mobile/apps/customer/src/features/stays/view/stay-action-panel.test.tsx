import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";

import { fetchVisitSlots } from "../queries";
import { StayActionSheet } from "./stay-action-panel";
import { mockProperty } from "./stay-test-data";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@vsolve/mobile-core", () => ({
  ProviderCheckoutHost:({children}:{children:unknown})=>children,
  useAuthStore: (selector: (state: { status: string }) => unknown) => selector({ status: "signedIn" }),
}));
jest.mock("@/features/session/customer-login-sheet", () => ({ CustomerLoginSheet: () => null }));
jest.mock("../queries", () => ({
  fetchStayQuote: () => Promise.resolve({ nightly_rate_paise: 900_000, total_quote_paise: 900_000 }),
  createStayEnquiry: jest.fn(),
  fetchVisitSlots: jest.fn(() => Promise.resolve([])),
  createStayVisit: jest.fn(),
}));

jest.mock("./contact-owner-card",()=>({ContactOwnerCard:({children}:{children:unknown})=>children}));
let client: QueryClient;

async function renderSheet(visits: boolean, initialMode?: "enquire" | "visit") {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <StayActionSheet
        open
        onOpenChange={jest.fn()}
        property={mockProperty({ visits_offered: visits })}
        initialMode={initialMode}
      />
    </QueryClientProvider>,
  );
}

afterEach(() => client.clear());

describe("StayActionSheet", () => {
  it("is just an enquiry when the owner does not offer visits", async () => {
    await renderSheet(false);
    expect(screen.getByText("Contact the owner")).toBeTruthy();
    expect(screen.queryByLabelText("How to get in touch")).toBeNull();
    expect(screen.getByText("Send enquiry")).toBeTruthy();
  });

  it("never opens on Visit when the owner does not offer visits", async () => {
    await renderSheet(false, "visit");
    expect(screen.getByText("Send enquiry")).toBeTruthy();
    expect(screen.queryByLabelText("How to get in touch")).toBeNull();
  });

  it("keeps Enquire and Visit in one sheet when the owner offers visits", async () => {
    // Hold the response until the loading state has actually been observed.
    let finish!: () => void;
    jest.mocked(fetchVisitSlots).mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve([]);
    }));
    await renderSheet(true);
    expect(screen.getByLabelText("How to get in touch")).toBeTruthy();
    expect(screen.getByText("Send enquiry")).toBeTruthy();

    await fireEvent.press(screen.getByRole("tab", { name: "Visit" }));
    expect(screen.queryByText("Send enquiry")).toBeNull();
    expect(await screen.findByText("Loading visiting times…")).toBeTruthy();
    finish();
    expect(await screen.findByText(/The owner has no visiting times/)).toBeTruthy();
    // The title says how the sheet was opened; switching tabs does not rename it.
    expect(screen.queryByText("Book a visit")).toBeNull();
  });

  it("opens on the Visit tab when asked", async () => {
    await renderSheet(true, "visit");
    expect(screen.getByText("Book a visit")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Visit", selected: true })).toBeTruthy();
  });
});
