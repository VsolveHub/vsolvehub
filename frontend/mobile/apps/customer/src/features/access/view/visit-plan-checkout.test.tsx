import { act, fireEvent, render } from "@testing-library/react-native";
import { Text } from "@vsolve/mobile-ui";
import { Pressable } from "react-native";

import type { VisitPlanState } from "../queries";
import { VisitPlanCheckout } from "./visit-plan-checkout";
import type { VisitPaymentDialogProps } from "./visit-payment-dialog";

/** What the pay box shows is what the visit-plan checkout is sent. */

const mockMutate = jest.fn();
const mockRefresh = jest.fn();
let mockFunding: unknown = null;
let mockDialog: VisitPaymentDialogProps | null = null;

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({}),
  useCompleteOrOpenCheckout: () => jest.fn(),
}));

jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  visitPlanPhase: () => "payable",
  usePaymentBox: () => ({
    preview: { to_pay_paise: 8900 },
    funding: mockFunding,
    refresh: mockRefresh,
  }),
}));

jest.mock("@/features/payment/view/pay-box", () => ({
  PayBox: () => null,
  AmountChangedNotice: () => null,
}));

jest.mock("@/features/account/view/profile-completion-dialog", () => ({
  useProfileCompletionGate: () => ({ run: (action: () => void) => action(), dialog: null }),
}));

jest.mock("@/features/legal/acceptance", () => ({ recordLegalAcceptance: jest.fn() }));
jest.mock("@/features/legal/acceptance-notice", () => ({ AcceptanceNotice: () => null }));
jest.mock("@/features/legal/booking-terms", () => ({ useBookingTerms: () => ({ data: [] }) }));

jest.mock("../adapters", () => ({
  toPlanCheckoutView: () => ({
    planId: "plan-1",
    planSize: 1,
    chargeableLabel: "₹99",
    creditLabel: null,
  }),
  toVisitTrackerView: () => ({ rows: [] }),
}));

jest.mock("../queries", () => ({
  useStartVisitPlanCheckout: () => ({ mutate: mockMutate, isPending: false, error: null }),
}));

jest.mock("./visit-payment-dialog", () => ({
  VisitPaymentDialog: (props: VisitPaymentDialogProps) => {
    mockDialog = props;
    return null;
  },
}));

const state = { plan: null } as unknown as VisitPlanState;

function show() {
  return render(
    <VisitPlanCheckout requirementId="req-1" state={state}>
      {(controls) => (
        <Pressable onPress={controls.openPayment}>
          <Text>Open payment</Text>
        </Pressable>
      )}
    </VisitPlanCheckout>,
  );
}

beforeEach(() => {
  mockMutate.mockReset();
  mockRefresh.mockReset();
  mockDialog = null;
  mockFunding = { coupon_code: "VISIT10", coin_burn_amount: 0, expected_to_pay_paise: 8900 };
});

test("the checkout is sent the coupon, coins and To pay the Customer was shown", async () => {
  const view = await show();
  await fireEvent.press(view.getByText("Open payment"));
  expect(mockDialog?.toPayPaise).toBe(8900);

  await act(async () => mockDialog!.onConfirm());

  expect(mockMutate).toHaveBeenCalledWith(
    expect.objectContaining({ planId: "plan-1", funding: mockFunding }),
    expect.anything(),
  );
});

test("nothing is sent until the server has priced the payment", async () => {
  mockFunding = null;
  const view = await show();
  await fireEvent.press(view.getByText("Open payment"));
  expect(mockDialog?.payDisabled).toBe(true);

  await act(async () => mockDialog!.onConfirm());

  expect(mockMutate).not.toHaveBeenCalled();
});

test("a changed amount re-prices and reopens the dialog", async () => {
  const { ApiRequestError } = jest.requireActual("@vsolve/api-client");
  const view = await show();
  await fireEvent.press(view.getByText("Open payment"));
  await act(async () => mockDialog!.onConfirm());
  expect(mockDialog?.open).toBe(false);

  const error = Object.assign(Object.create(ApiRequestError.prototype), {
    code: "payment_preview_changed",
  });
  await act(async () => mockMutate.mock.calls[0]![1].onError(error));

  expect(mockRefresh).toHaveBeenCalled();
  expect(mockDialog?.open).toBe(true);
});
