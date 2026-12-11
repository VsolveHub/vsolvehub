import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../i18n/catalogs";
import { CancellationRequestCard } from "./cancellation-request-card";

const mockMutate = jest.fn();
let mockLive: { data: unknown };

jest.mock("../cancellation-queries", () => ({
  useLiveCancellation: () => mockLive,
  useDecideCancellation: () => ({
    mutate: mockMutate,
    reset: jest.fn(),
    isPending: false,
    isError: false,
    error: null,
  }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
}));

const show = () =>
  render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <CancellationRequestCard requirementId="r1" />
    </I18nProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockLive = { data: { id: "c1", status: "AWAITING_CONFIRMATION", actor_role: "CUSTOMER" } };
});

describe("CancellationRequestCard", () => {
  it("shows nothing when nobody has asked to cancel", async () => {
    mockLive = { data: null };
    const view = await show();
    expect(view.queryByText("The customer wants to cancel this job")).toBeNull();
  });

  it("agrees only after the confirmation", async () => {
    const view = await show();
    await fireEvent.press(view.getByText("Agree to cancel"));
    expect(mockMutate).not.toHaveBeenCalled();

    const buttons = view.getAllByText("Agree to cancel");
    await fireEvent.press(buttons[buttons.length - 1]!);
    expect(mockMutate.mock.calls[0][0]).toEqual({ cancellationId: "c1", confirm: true });
  });
});
