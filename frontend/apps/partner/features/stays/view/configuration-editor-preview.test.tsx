import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("../queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../queries")>();
  return { ...actual, createPartnerStayUnit: vi.fn() };
});

import { withI18n } from "@/i18n/test-utils";

import { createPartnerStayUnit, type StayProperty } from "../queries";
import { ConfigurationEditor } from "./configuration-editor";

describe("room setup preview", () => {
  it("previews current choices without submitting or clearing the room form", async () => {
    const client = new QueryClient();
    const property = {
      id: "property-1", title: "Lakeview", location_text: "Hyderabad",
      price_period: "MONTH", room_style: "PRIVATE", units: [], managed_floors: [],
    } as unknown as StayProperty;
    render(withI18n(<QueryClientProvider client={client}><ConfigurationEditor property={property} variant={undefined} /></QueryClientProvider>));

    fireEvent.change(screen.getByRole("combobox", { name: /^Room type/ }), { target: { value: "__other__" } });
    fireEvent.change(screen.getByRole("textbox", { name: /^Custom room type/ }), { target: { value: "Garden suite" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /^Maximum guests/ }), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    const preview = await screen.findByRole("dialog", { name: "Guest listing preview" });
    expect(within(preview).getByRole("heading", { name: "Garden suite" })).toBeInTheDocument();
    expect(within(preview).getByText("Up to 3 guests")).toBeInTheDocument();
    expect(createPartnerStayUnit).not.toHaveBeenCalled();

    fireEvent.click(within(preview).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Guest listing preview" })).not.toBeInTheDocument());
    expect(screen.getByRole("textbox", { name: /^Custom room type/ })).toHaveValue("Garden suite");
    expect(screen.getByRole("spinbutton", { name: /^Maximum guests/ })).toHaveValue(3);
  });
});
