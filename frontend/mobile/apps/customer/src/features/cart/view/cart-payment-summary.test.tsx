import { fireEvent, render } from "@testing-library/react-native";

import { CartPaymentSummary } from "./cart-payment-summary";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const money = (amount_paise: number) => ({ amount_paise, currency: "INR" });

const ITEMS = [
  { id: "door", service_name: "Door repair", quantity: 1, amount: money(24900) },
  { id: "tap", service_name: "Tap installation", quantity: 1, amount: money(12900) },
] as never[];

const ESTIMATE = {
  visits: [
    {
      key: "carpenter",
      label: "Carpenter",
      cart_item_ids: ["door"],
      subtotal: money(24900),
      minimum_visit_topup: money(0),
      platform_fee: money(2900),
      tax: money(4241),
      total: money(27800),
    },
    {
      key: "plumber",
      label: "Plumber",
      cart_item_ids: ["tap"],
      subtotal: money(12900),
      minimum_visit_topup: money(7000),
      platform_fee: money(2900),
      tax: money(3478),
      total: money(22800),
    },
  ],
  subtotal: money(37800),
  minimum_visit_topup: money(7000),
  platform_fee: money(5800),
  platform_fee_per_visit: money(2900),
  tax: money(7719),
  total: money(50600),
} as never;

test("one row per professional, with each visit's own total and the amount to pay", async () => {
  const view = await render(<CartPaymentSummary estimate={ESTIMATE} items={ITEMS} />);

  expect(view.getByText("Carpenter")).toBeTruthy();
  expect(view.getByText("Plumber")).toBeTruthy();
  expect(view.getByText("Amount to pay")).toBeTruthy();
  expect(view.getByText(/2 professionals, so 2 visits/)).toBeTruthy();
  expect(view.getByText(/per professional visit/)).toBeTruthy();
});

test("tapping a professional opens what that visit is made of", async () => {
  const view = await render(<CartPaymentSummary estimate={ESTIMATE} items={ITEMS} />);

  await fireEvent.press(view.getByLabelText(/^Plumber,/));

  expect(view.getByText("Tap installation")).toBeTruthy();
  expect(view.getByText("Minimum visit charge")).toBeTruthy();
  expect(view.getByText("Platform fee")).toBeTruthy();
  expect(view.getByText("Visit total")).toBeTruthy();
  // The other professional's work is not in this visit.
  expect(view.queryByText("Door repair")).toBeNull();
});
