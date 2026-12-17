import { renderHook } from "@testing-library/react-native";

import { useFeePayBox } from "./use-fee-pay-box";

let mockToPay: number | null = null;

jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({}) }));
jest.mock("@vsolve/query/native", () => ({
  ...jest.requireActual("@vsolve/query/native"),
  usePaymentBox: () => ({
    preview: mockToPay === null ? null : { to_pay_paise: mockToPay },
    funding: null,
    refresh: jest.fn(),
  }),
}));

async function label(moment: "payable" | "retry", toPay: number | null) {
  mockToPay = toPay;
  const { result } = await renderHook(() => useFeePayBox("req-1", true));
  return result.current.label(moment, "₹800");
}

test("names the fee until the server has priced it", async () => {
  expect(await label("payable", null)).toBe("Pay ₹800 & confirm");
});

test("names the server's To pay once it has", async () => {
  expect(await label("payable", 74_000)).toBe("Pay ₹740 & confirm");
});

test("a failed attempt is retried with the amount named", async () => {
  expect(await label("retry", 74_000)).toBe("Try again — Pay ₹740 & confirm");
});

test("says Confirm when a coupon and V Coins cover the whole fee", async () => {
  expect(await label("payable", 0)).toBe("Confirm");
});
