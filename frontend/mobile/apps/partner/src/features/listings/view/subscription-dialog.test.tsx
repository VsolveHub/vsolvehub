import { render, screen } from "@testing-library/react-native";

import type { VendorSubscriptionPlan } from "../model";
import { SubscriptionDialog } from "./subscription-dialog";

const mockShop = { active: false };
jest.mock("@vsolve/mobile-core", () => ({
  restoreAppStorePurchases: jest.fn(),
  useAppStoreShop: () => ({
    active: mockShop.active, isLoading: false, isError: false,
    find: ({ plan_id }: { plan_id: string }) =>
      mockShop.active && plan_id === "gold" ? { displayPrice: "₹599.00" } : undefined,
  }),
}));

const plan = (id: string, price_paise: number) =>
  ({ id, name: id, price_paise, max_active_listings: 3, duration_days: 30, premium_capabilities: [] }) as unknown as VendorSubscriptionPlan;
const plans = [plan("free", 0), plan("gold", 49900), plan("silver", 29900)];
const show = () => render(<SubscriptionDialog isOpen onClose={jest.fn()} plans={plans} onSubscribe={jest.fn()} />);

it("shows every plan at our price off iPhone", async () => {
  mockShop.active = false;
  await show();
  expect(screen.getByText("₹499")).toBeTruthy();
  expect(screen.getByText("₹299")).toBeTruthy();
  expect(screen.queryByText("Restore purchases")).toBeNull();
});

it("shows only the free plan and what Apple sells on iPhone", async () => {
  mockShop.active = true;
  await show();
  expect(screen.getByText("₹0")).toBeTruthy();
  expect(screen.getByText("₹599.00")).toBeTruthy();
  expect(screen.queryByText("silver")).toBeNull();
  expect(screen.getByText("Restore purchases")).toBeTruthy();
});
