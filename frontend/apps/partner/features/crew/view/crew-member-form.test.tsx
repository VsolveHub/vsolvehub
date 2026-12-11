import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { withI18n } from "@/i18n/test-utils";

import { CrewMemberForm } from "./crew-member-form";

/**
 * Adding one person: name, mobile number, man or woman, supervisor — and nothing else.
 *
 * The number is the part worth pinning. It is ten digits after a fixed "+91"; letters and a
 * pasted country code are dealt with before the lead sees a wrong number, and a wrong one is said
 * in words rather than refused silently.
 */
let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return withI18n(<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>);
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

function open(onSubmit = vi.fn()) {
  render(<CrewMemberForm open onOpenChange={() => undefined} onSubmit={onSubmit} />, { wrapper });
  return onSubmit;
}

const phoneInput = () => screen.getByRole("textbox", { name: /mobile number digits/i });

describe("CrewMemberForm", () => {
  it("asks for four things and no skills or documents", () => {
    open();

    expect(screen.getByRole("textbox", { name: /^name/i })).toBeInTheDocument();
    expect(phoneInput()).toBeInTheDocument();
    expect(screen.getByLabelText(/man or woman/i)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /report attendance/i })).toBeInTheDocument();
    expect(screen.queryByText(/what they do/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/government id/i)).not.toBeInTheDocument();
  });

  it("shows +91 as fixed text and keeps only digits in the field", () => {
    open();

    expect(screen.getByText("+91")).toBeInTheDocument();
    fireEvent.change(phoneInput(), { target: { value: "98a76-54 3210" } });

    expect(phoneInput()).toHaveValue("9876543210");
  });

  it("drops a pasted country code instead of failing on it", () => {
    open();
    fireEvent.change(phoneInput(), { target: { value: "+91 98765 43210" } });

    expect(phoneInput()).toHaveValue("9876543210");
  });

  it("says in words when the number starts with the wrong digit", () => {
    open();
    fireEvent.change(phoneInput(), { target: { value: "1234567890" } });

    expect(screen.getByText(/starts with 6, 7, 8 or 9/i)).toBeInTheDocument();
  });

  it("will not submit a short number, and says so after a try", () => {
    const onSubmit = open();
    fireEvent.change(screen.getByRole("textbox", { name: /^name/i }), {
      target: { value: "Asha Rao" },
    });
    fireEvent.change(phoneInput(), { target: { value: "98765" } });
    fireEvent.click(screen.getByRole("button", { name: /add to roster/i }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(/mobile number has 10 digits/i)).toBeInTheDocument();
  });

  it("submits the number in the +91 form the server takes", () => {
    const onSubmit = open();
    fireEvent.change(screen.getByRole("textbox", { name: /^name/i }), {
      target: { value: "  Asha Rao " },
    });
    fireEvent.change(phoneInput(), { target: { value: "9876543210" } });
    fireEvent.change(screen.getByLabelText(/man or woman/i), { target: { value: "WOMAN" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /report attendance/i }));
    fireEvent.click(screen.getByRole("button", { name: /add to roster/i }));

    expect(onSubmit).toHaveBeenCalledWith({
      displayName: "Asha Rao",
      phoneE164: "+919876543210",
      isSupervisor: true,
      gender: "WOMAN",
    });
  });
});
