import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { useContext } from "react";
import { describe, expect, it } from "vitest";

import { QueryProvider } from "./provider";
import { SignInPathContext, afterSignOutPath } from "./session";

describe("where signing out goes", () => {
  it("sends Operations to its front page, which has no /login", () => {
    expect(afterSignOutPath("/operations/stays", "/")).toBe("/");
    expect(afterSignOutPath("/ops/operations/stays", "/ops")).toBe("/ops");
  });

  it("reloads the Operations front page, because it is also the signed-in home", () => {
    expect(afterSignOutPath("/", "/")).toBe("/");
    expect(afterSignOutPath("/ops", "/ops")).toBe("/ops");
  });

  it("keeps partners in the partner app behind a base path", () => {
    expect(afterSignOutPath("/partner/stays", "/partner/login")).toBe("/partner/login");
  });

  it("stays put on a login page, so its ?next= survives", () => {
    expect(afterSignOutPath("/login", "/login")).toBeNull();
    expect(afterSignOutPath("/partner/login", "/partner/login")).toBeNull();
    expect(afterSignOutPath("/login-help", "/login")).toBe("/login");
  });

  it("is /login unless the app says otherwise", () => {
    const useSignInPath = () => useContext(SignInPathContext);
    expect(
      renderHook(useSignInPath, {
        wrapper: ({ children }) => <QueryProvider>{children}</QueryProvider>,
      }).result.current,
    ).toBe("/login");
    expect(
      renderHook(useSignInPath, {
        wrapper: ({ children }) => <QueryProvider signInPath="/ops">{children}</QueryProvider>,
      }).result.current,
    ).toBe("/ops");
    expect(
      renderHook(useSignInPath, {
        wrapper: ({ children }) => (
          <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
        ),
      }).result.current,
    ).toBe("/login");
  });
});
