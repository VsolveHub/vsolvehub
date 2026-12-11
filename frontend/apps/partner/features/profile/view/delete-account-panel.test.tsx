import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "@vsolve/api-client";
import { withI18n } from "@/i18n/test-utils";
import { DeleteAccountPanel } from "./delete-account-panel";

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(), reset: vi.fn(), logout: vi.fn(), back: vi.fn(), replace: vi.fn(),
  state: { isPending: false, isError: false, error: null as unknown },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ back: mocks.back, replace: mocks.replace }) }));
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => ({}) }));
vi.mock("../queries", () => ({ useRequestAccountDeletion: () => ({ ...mocks.state, mutate: mocks.mutate, reset: mocks.reset }) }));
vi.mock("@vsolve/query", () => ({ useLogout: () => ({ mutate: mocks.logout, isPending: false }) }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state = { isPending: false, isError: false, error: null };
});
function openConfirmation() {
  fireEvent.click(screen.getByRole("button", { name: "Continue to deletion" }));
  return screen.getByRole("textbox", { name: "Type DELETE to confirm" });
}
describe("partner account deletion", () => {
  it("shows the warning first and sends one request after typed confirmation", () => {
    render(withI18n(<DeleteAccountPanel />));
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep my account" })).toBeInTheDocument();
    const input = openConfirmation();
    const submit = screen.getByRole("button", { name: "Delete my account" });
    expect(submit).toBeDisabled();
    fireEvent.change(input, { target: { value: "DELETE" } });
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("shows a refusal inline instead of success", () => {
    mocks.state.isError = true;
    mocks.state.error = new ApiRequestError(409, {
      code: "account_deletion_open_work", message: "Open work", details: {}, retryable: false, request_id: "test",
    });
    render(withI18n(<DeleteAccountPanel />));
    openConfirmation();
    expect(screen.getByRole("alert")).toHaveTextContent("You have jobs that are still open.");
    expect(screen.queryByText("Your account is closed")).not.toBeInTheDocument();
  });
  it("shows the server date, replaces the warning heading, and signs out on Back", () => {
    render(withI18n(<DeleteAccountPanel />));
    fireEvent.change(openConfirmation(), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    act(() => mocks.mutate.mock.calls[0]?.[1].onSuccess({ scheduled_for: "2026-12-23T00:00:00Z" }));
    expect(screen.getByRole("heading", { name: "Your account is closed" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Delete your account?" })).not.toBeInTheDocument();
    expect(screen.getByText(/23 Dec 2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(mocks.logout).toHaveBeenCalledTimes(1);
  });
  it("does not invent a date when one is absent", () => {
    render(withI18n(<DeleteAccountPanel />));
    fireEvent.change(openConfirmation(), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    act(() => mocks.mutate.mock.calls[0]?.[1].onSuccess({ scheduled_for: null }));
    expect(screen.getByText("Your deletion request has been received. Contact support to confirm its scheduled date.")).toBeInTheDocument();
  });
});

it("browser Back returns from confirmation to the warning", () => {
  render(withI18n(<DeleteAccountPanel />));
  openConfirmation();
  fireEvent.popState(window);
  expect(screen.getByRole("heading", { name: "Delete your account?" })).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});
it("blocks Back during submission and permits retry after an error", () => {
  render(withI18n(<DeleteAccountPanel />));
  fireEvent.change(openConfirmation(), { target: { value: "DELETE" } });
  fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
  fireEvent.click(screen.getByRole("button", { name: "Go back" }));
  expect(mocks.back).not.toHaveBeenCalled();
  act(() => mocks.mutate.mock.calls[0]?.[1].onError(new Error("offline")));
  fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
  expect(mocks.mutate).toHaveBeenCalledTimes(2);
});
