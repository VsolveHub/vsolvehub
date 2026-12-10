import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  isResolving: false,
  isAuthenticated: true,
  isAnonymous: false,
  isUnavailable: false,
  userId: "customer-1",
  phoneNumber: "+919876543210",
  displayName: "Gopal",
  fullName: "Gopal Rao",
  email: "gopal@example.test",
  dateJoined: "2026-01-12T08:30:00Z",
  activeRole: "customer",
  refetch: vi.fn(),
}));
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
const logout = vi.hoisted(() => ({
  mutate: vi.fn((_input: undefined, options?: { onSuccess?: () => void }) => {
    options?.onSuccess?.();
  }),
  isPending: false,
  isError: false,
  error: null,
}));

vi.mock("@/features/session/queries", () => ({ useCustomerSession: () => session }));
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@vsolve/query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vsolve/query")>()),
  useLogout: () => logout,
}));

const { ProfileOverview } = await import("./profile-overview");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ProfileOverview", () => {
  it("shows only the name and mobile number on the card, with a pencil to edit", () => {
    render(<ProfileOverview />);

    const card = screen.getByRole("region", { name: "Gopal" });
    expect(within(card).getByText("+91 98765 43210")).toBeInTheDocument();
    expect(within(card).queryByText(/member since/i)).not.toBeInTheDocument();
    expect(within(card).queryByText(/personal profile/i)).not.toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Edit profile" })).toHaveAttribute(
      "href",
      "/account/edit",
    );
  });

  it("leads to privacy, where the account can be deleted", () => {
    render(<ProfileOverview />);

    const menu = screen.getByRole("navigation", { name: "Profile actions" });
    expect(within(menu).getByRole("link", { name: /privacy.*delete your account/i })).toHaveAttribute(
      "href",
      "/account/privacy",
    );
  });

  it("goes to login after sign out succeeds", () => {
    render(<ProfileOverview />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    expect(router.replace).toHaveBeenCalledWith("/login");
    expect(router.refresh).toHaveBeenCalledOnce();
  });
});
