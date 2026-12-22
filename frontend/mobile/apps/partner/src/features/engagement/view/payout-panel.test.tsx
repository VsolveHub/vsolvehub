import { render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../i18n/catalogs";
import { PROJECT_WORDING } from "../model/engagement-copy";
import { PayoutPanel } from "./payout-panel";

let mockAccount: Record<string, unknown>;

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/features/earnings/queries", () => ({
  usePartnerPayoutAccount: () => mockAccount,
  isNoPayoutAccount: () => true,
}));
jest.mock("@/features/earnings/view/payout-account-card", () => ({ BANK_ACCOUNT_ROUTE: "/money/bank-account" }));

const base = {
  commercial_mode: "MANAGED_PAYMENT_REQUIRED",
  approved_total_paise: 50000,
  released_total_paise: 20000,
  refunded_total_paise: 0,
  stages: [
    { id: "s1", position: 1, label: "Tiling", amount_paise: 50000, status: "APPROVED", payout_release_due_at: null, released_at: null },
  ],
};

const show = (engagement: unknown) =>
  render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <PayoutPanel engagement={engagement as never} wording={PROJECT_WORDING} />
    </I18nProvider>,
  );

beforeEach(() => {
  mockAccount = { isPending: false, isError: false, data: { is_payable_now: true, verified_at: "2026-01-01" } };
});

describe("PayoutPanel", () => {
  it("says the money is earned and tells a missing bank account apart", async () => {
    mockAccount = { isPending: false, isError: true, error: new Error("none") };
    const view = await show(base);
    expect(view.getByText("Your money")).toBeTruthy();
    expect(view.getAllByText("₹500").length).toBeGreaterThanOrEqual(1);
    expect(view.getByText("₹300")).toBeTruthy();
    expect(view.getByText("Add your bank details")).toBeTruthy();
  });

  it("says nothing is held when the customer pays directly", async () => {
    const view = await show({ ...base, commercial_mode: "LEAD_ONLY" });
    expect(view.queryByText("Still held")).toBeNull();
  });
});
