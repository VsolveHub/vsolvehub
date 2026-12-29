import { Platform } from "react-native";

import { buyFromAppStore, deliverUnfinishedPurchases, usesAppStore } from "./app-store";

const mockPost = jest.fn();
const mockStore = {
  getProducts: jest.fn(), purchase: jest.fn(), getUnfinished: jest.fn(),
  finish: jest.fn(), sync: jest.fn(), addListener: jest.fn(),
};
jest.mock("@vsolve/mobile-store-kit", () => ({ storeKit: () => mockStore }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "key" }));
jest.mock("../api/client", () => ({ getApiClient: () => ({ POST: mockPost }) }));
jest.mock("@vsolve/api-client", () => ({
  request: (call: () => unknown) => call(),
  isApiRequestError: (error: { code?: string }) => Boolean(error.code),
}));

const PURCHASES = "/api/v1/app-store/purchases";
const TRANSACTIONS = "/api/v1/app-store/transactions";
const transaction = { transactionId: "1", signedTransaction: "signed" };
const product = { product_id: "plan" };
let server: () => Promise<unknown>;

beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = "ios";
  mockStore.getUnfinished.mockResolvedValue([]);
  mockStore.finish.mockResolvedValue(true);
  server = async () => ({ payment_attempt_id: "attempt", delivered: true });
  mockPost.mockImplementation((url: string) =>
    url === PURCHASES ? Promise.resolve({ payment_attempt_id: "attempt", product_id: "plan" }) : server(),
  );
});

it("ties the purchase to the server's own record and finishes it only after delivery", async () => {
  mockStore.purchase.mockResolvedValue({ status: "purchased", transaction });
  let finishedEarly = false;
  server = async () => {
    finishedEarly = mockStore.finish.mock.calls.length > 0;
    return { payment_attempt_id: "attempt", delivered: true };
  };
  await expect(buyFromAppStore(product, { propertyId: "home" })).resolves.toBe("delivered");
  expect(mockPost).toHaveBeenCalledWith(PURCHASES, expect.objectContaining({
    body: { product_id: "plan", property_id: "home" },
  }));
  expect(mockStore.purchase).toHaveBeenCalledWith("plan", "attempt");
  expect(finishedEarly).toBe(false);
  expect(mockStore.finish).toHaveBeenCalledWith("1");
});

it("keeps a paid purchase open when our server cannot be reached, and delivers it later", async () => {
  mockStore.purchase.mockResolvedValue({ status: "purchased", transaction });
  server = () => Promise.reject(new Error("offline"));
  await expect(buyFromAppStore(product)).resolves.toBe("processing");
  expect(mockStore.finish).not.toHaveBeenCalled();

  server = async () => ({ delivered: true });
  mockStore.getUnfinished.mockResolvedValue([transaction]);
  await expect(deliverUnfinishedPurchases()).resolves.toBe(1);
  expect(mockStore.finish).toHaveBeenCalledWith("1");
});

it("reports a refusal and never finishes it", async () => {
  mockStore.purchase.mockResolvedValue({ status: "purchased", transaction });
  const refused = Object.assign(new Error("no"), { code: "app_store_purchase_refused" });
  server = () => Promise.reject(refused);
  await expect(buyFromAppStore(product)).rejects.toBe(refused);
  expect(mockStore.finish).not.toHaveBeenCalled();
});

it.each(["cancelled", "pending"])("sends nothing when Apple says %s", async (status) => {
  mockStore.purchase.mockResolvedValue({ status });
  await expect(buyFromAppStore(product)).resolves.toBe(status);
  expect(mockPost).not.toHaveBeenCalledWith(TRANSACTIONS, expect.anything());
});

it("sends one transaction once when two paths deliver it together", async () => {
  mockStore.getUnfinished.mockResolvedValue([transaction]);
  await Promise.all([deliverUnfinishedPurchases(), deliverUnfinishedPurchases()]);
  expect(mockPost).toHaveBeenCalledTimes(1);
});

it("does nothing on Android", async () => {
  Platform.OS = "android";
  expect(usesAppStore()).toBe(false);
  await expect(deliverUnfinishedPurchases()).resolves.toBe(0);
  expect(mockStore.getUnfinished).not.toHaveBeenCalled();
});
