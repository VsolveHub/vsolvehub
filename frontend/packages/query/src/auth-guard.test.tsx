import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "@vsolve/api-client";

import { queryKeys } from "./keys";
import { useAuthGuard } from "./session";

/** A signed-in person who holds the Partner role but is currently acting as a Customer. */
const SESSION = {
  user: { id: "u1", roles: ["customer", "partner"] },
  active_role: "customer",
};

function setup(enabled: boolean) {
  const POST = vi.fn(async () => ({
    data: { active_role: "partner" },
    response: new Response(null, { status: 200 }),
  }));
  const GET = vi.fn(async () => ({
    data: SESSION,
    response: new Response(null, { status: 200 }),
  }));
  const client = new QueryClient();
  // Cached from before, as it is for a moment while someone signs out.
  client.setQueryData(queryKeys.session.current(), SESSION);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  renderHook(
    () =>
      useAuthGuard({ GET, POST } as unknown as ApiClient, {
        enabled,
        requiredRoles: ["partner"],
        requireActiveRole: true,
      }),
    { wrapper },
  );
  return { POST };
}

describe("useAuthGuard automatic role switch", () => {
  it("switches while the guard is enabled", async () => {
    const { POST } = setup(true);
    await waitFor(() => expect(POST).toHaveBeenCalledTimes(1));
  });

  it("sends nothing once the guard is disabled, even with a session still cached", async () => {
    const { POST } = setup(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(POST).not.toHaveBeenCalled();
  });
});
