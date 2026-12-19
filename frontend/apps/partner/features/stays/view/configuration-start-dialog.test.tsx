import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { withI18n } from "@/i18n/test-utils";

import type { StayProperty, StayUnit } from "../queries";
import { ConfigurationStartDialog } from "./configuration-start-dialog";

const property = { id: "property-1", title: "Lakeview", price_period: "MONTH", room_style: "SHARED" } as unknown as StayProperty;
const options = [
  { id: "root", name: "Double Sharing", configuration_name: "Economy", prices: [{ period: "MONTH", amount_paise: 850000 }], attributes: { ac: "Non-AC" } },
  { id: "balcony", room_type: "root", name: "Double Sharing", configuration_name: "AC Balcony", prices: [{ period: "MONTH", amount_paise: 950000 }], attributes: { ac: "AC", balcony: "Private" } },
] as unknown as StayUnit[];

function mount(onChoose = vi.fn(), onClose = vi.fn()) {
  render(withI18n(<ConfigurationStartDialog open property={property} rootName="Double Sharing" options={options} onChoose={onChoose} onClose={onClose} />));
  return { onChoose, onClose };
}

describe("create configuration popup", () => {
  it("opens as a dialog naming the room type and both choices", () => {
    mount();
    const dialog = screen.getByRole("dialog", { name: "Create configuration" });
    expect(within(dialog).getByText("Double Sharing")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /Use existing configuration/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /Start from scratch/ })).toBeInTheDocument();
  });

  it("starts from scratch without a source", () => {
    const { onChoose } = mount();
    fireEvent.click(screen.getByRole("button", { name: /Start from scratch/ }));
    expect(onChoose).toHaveBeenCalledWith();
  });

  it("lists the existing configurations and hands back the one picked", () => {
    const { onChoose } = mount();
    fireEvent.click(screen.getByRole("button", { name: /Use existing configuration/ }));
    expect(screen.getByRole("dialog", { name: "Use existing configuration" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /AC Balcony/ }));
    expect(onChoose).toHaveBeenCalledWith("balcony");
  });

  it("goes back from the list to the two choices, and closes from the close button", () => {
    const { onClose } = mount();
    fireEvent.click(screen.getByRole("button", { name: /Use existing configuration/ }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog", { name: "Create configuration" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });
});
