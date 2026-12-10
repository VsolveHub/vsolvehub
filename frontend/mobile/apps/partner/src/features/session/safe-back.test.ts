import { safeBack } from "./safe-back";
it("uses navigator history when available and a known route otherwise", () => {
  const router = { canGoBack: jest.fn(() => true), back: jest.fn(), replace: jest.fn() };
  safeBack(router);
  expect(router.back).toHaveBeenCalledTimes(1);
  router.canGoBack.mockReturnValue(false);
  safeBack(router);
  expect(router.replace).toHaveBeenCalledWith("/me");
  safeBack(router, "/apply");
  expect(router.replace).toHaveBeenLastCalledWith("/apply");
  expect(router.back).toHaveBeenCalledTimes(1);
});
