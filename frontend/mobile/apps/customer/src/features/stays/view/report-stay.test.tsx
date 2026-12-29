import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { ReportStay } from "./report-stay";

const mockPush = jest.fn();
const mockReport = jest.fn();
let mockStatus = "signedIn";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (select: (state: { status: string }) => unknown) => select({ status: mockStatus }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("../queries", () => ({ reportStay: (...args: unknown[]) => mockReport(...args) }));

function show() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ReportStay propertyId="stay-1" slug="demo-pg" />
    </QueryClientProvider>,
  );
}

describe("ReportStay", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStatus = "signedIn";
    mockReport.mockResolvedValue({ received: true });
  });

  it("sends the chosen reason and words, then says the report was sent", async () => {
    await show();
    await fireEvent.press(screen.getByText("Report this stay"));
    expect(screen.getByRole("button", { name: "Send report" })).toBeDisabled();

    await fireEvent.press(screen.getByText("Offensive words or photos"));
    await fireEvent.changeText(screen.getByLabelText("Tell us more"), "  Rude photo ");
    await fireEvent.press(screen.getByRole("button", { name: "Send report" }));

    await waitFor(() => expect(screen.getByText("Report sent")).toBeTruthy());
    expect(mockReport).toHaveBeenCalledWith("stay-1", "OFFENSIVE_CONTENT", "Rude photo");
  });

  it("keeps the form and shows the problem when the report does not go through", async () => {
    mockReport.mockRejectedValue(new Error("offline"));
    await show();
    await fireEvent.press(screen.getByText("Report this stay"));
    await fireEvent.press(screen.getByText("Something else"));
    await fireEvent.press(screen.getByRole("button", { name: "Send report" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Report sent")).toBeNull();
  });

  it("asks a signed-out visitor to sign in and brings them back to the stay", async () => {
    mockStatus = "signedOut";
    await show();
    await fireEvent.press(screen.getByText("Report this stay"));

    expect(mockPush).toHaveBeenCalledWith("/login?next=%2Fstays%2Fdemo-pg");
    expect(mockReport).not.toHaveBeenCalled();
  });
});
