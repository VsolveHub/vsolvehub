import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const search = vi.hoisted(() => ({ value: "" }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search.value),
}));

vi.mock("../queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../queries")>();
  return { ...actual, createPartnerStayUnit: vi.fn() };
});

import { withI18n } from "@/i18n/test-utils";

import { createPartnerStayUnit, type StayProperty } from "../queries";
import { ConfigurationEditor } from "./configuration-editor";

const property = {
  id: "property-1", title: "Lakeview", location_text: "Hyderabad",
  price_period: "MONTH", room_style: "PRIVATE", units: [], managed_floors: ["Ground floor", "First floor"],
} as unknown as StayProperty;

function renderEditor(query = "") {
  search.value = query;
  const client = new QueryClient();
  render(withI18n(<QueryClientProvider client={client}><ConfigurationEditor property={property} variant={undefined} /></QueryClientProvider>));
}

describe("what stopped a room type from saving", () => {
  it("names the missing answer instead of saying the screen could not be displayed", async () => {
    renderEditor();
    // The browser's own check stops an empty required box before the editor's checks run.
    fireEvent.change(screen.getByRole("textbox", { name: /^Room numbers/ }), { target: { value: "101" } });
    fireEvent.click(screen.getByRole("button", { name: "Create room type" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Select a room type, or choose Other and enter a name.");
    expect(screen.queryByText(/could not be displayed/)).not.toBeInTheDocument();
    expect(createPartnerStayUnit).not.toHaveBeenCalled();
  });

  it("says it right above the button in the listing setup's bottom bar", async () => {
    renderEditor("from=setup");
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Room type" })).getByRole("radio", { name: "2 BHK" }));
    fireEvent.change(screen.getByRole("textbox", { name: /^Room numbers/ }), { target: { value: "101" } });
    fireEvent.click(screen.getByRole("button", { name: "Create room type" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a price above ₹0 for each row.");
    expect(createPartnerStayUnit).not.toHaveBeenCalled();
  });
});

describe("room setup preview", () => {
  it("asks every question as taps, so no popup can open past a phone's edge", () => {
    renderEditor();

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    const roomType = screen.getByRole("radiogroup", { name: "Room type" });
    fireEvent.click(within(roomType).getByRole("radio", { name: "2 BHK" }));
    expect(within(roomType).getByRole("radio", { name: "2 BHK" })).toBeChecked();

    const period = screen.getByRole("radiogroup", { name: "Price period" });
    expect(within(period).getByRole("radio", { name: "per month" })).toBeChecked();
    fireEvent.click(within(period).getByRole("radio", { name: "per night" }));
    expect(within(period).getByRole("radio", { name: "per night" })).toBeChecked();

    expect(within(screen.getByRole("radiogroup", { name: "View" })).getByRole("radio", { name: "Not specified" })).toBeChecked();
    expect(screen.getByRole("radiogroup", { name: "Floor" })).toBeInTheDocument();
    const displayName = screen.getByRole("radiogroup", { name: "Configuration display name" });
    expect(within(displayName).getAllByRole("radio")[0]).toBeChecked();
  });

  it("previews current choices without submitting or clearing the room form", async () => {
    renderEditor();

    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Room type" })).getByRole("radio", { name: "Other" }));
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
