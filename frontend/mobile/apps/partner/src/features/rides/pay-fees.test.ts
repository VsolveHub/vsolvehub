import { feePaymentScope, payFees } from "./queries";

const mockRequest = jest.fn();
const mockClear = jest.fn();
const mockKey = jest.fn((scope: string) => `key-for-${scope}`);
let mockHeaders: unknown[] = [];

class MockApiError extends Error {
  constructor(readonly retryable: boolean) {
    super("refused");
  }
}

jest.mock("@vsolve/api-client", () => ({
  request: (call: () => unknown) => mockRequest(call),
  getStableIdempotencyKey: (scope: string) => mockKey(scope),
  clearIdempotencyKey: (scope: string) => mockClear(scope),
  isApiRequestError: (error: unknown) => error instanceof MockApiError,
}));
jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({
    POST: (_path: string, init: { params: { header: unknown } }) => {
      mockHeaders.push(init.params.header);
      return init;
    },
  }),
}));

beforeEach(() => {
  mockRequest.mockReset();
  mockClear.mockReset();
  mockHeaders = [];
});

test("sends one idempotency key until the payment starts, and a new one once another day falls due", async () => {
  mockRequest.mockImplementation(async (call: () => unknown) => {
    call();
    return { payment_attempt_id: "pa-1", amount_paise: 900 };
  });

  await payFees("2026-11-10");

  expect(mockHeaders).toEqual([{ "Idempotency-Key": "key-for-rides.fees.2026-11-10" }]);
  expect(mockClear).toHaveBeenCalledWith(feePaymentScope("2026-11-10"));
  expect(feePaymentScope("2026-11-11")).not.toBe(feePaymentScope("2026-11-10"));
});

test("keeps the key after a network failure, so the retry is the same payment", async () => {
  mockRequest.mockRejectedValue(new TypeError("Network request failed"));

  await expect(payFees("2026-11-10")).rejects.toThrow("Network request failed");
  expect(mockClear).not.toHaveBeenCalled();
});

test("lets the key go after a final refusal, so the next tap is a new request", async () => {
  mockRequest.mockRejectedValue(new MockApiError(false));

  await expect(payFees("2026-11-10")).rejects.toThrow("refused");
  expect(mockClear).toHaveBeenCalledWith("rides.fees.2026-11-10");
});
