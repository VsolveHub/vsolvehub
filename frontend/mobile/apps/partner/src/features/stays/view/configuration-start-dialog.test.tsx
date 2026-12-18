import { fireEvent, render, screen } from "@testing-library/react-native";

import type { StayProperty, StayUnit } from "../room-management-queries";
import { ConfigurationStartDialog } from "./configuration-start-dialog";

const property = { id: "property", title: "Lakeview", price_period: "MONTH", room_style: "SHARED" } as unknown as StayProperty;
const options = [
  { id: "root", name: "Double Sharing", configuration_name: "Economy", prices: [{ period: "MONTH", amount_paise: 850000 }], attributes: { ac: "Non-AC" } },
  { id: "balcony", room_type: "root", name: "Double Sharing", configuration_name: "AC Balcony", prices: [{ period: "MONTH", amount_paise: 950000 }], attributes: { ac: "AC", balcony: "Private" } },
] as unknown as StayUnit[];

async function mount() {
  const onChoose = jest.fn();
  const onClose = jest.fn();
  await render(<ConfigurationStartDialog open property={property} rootName="Double Sharing" options={options} onChoose={onChoose} onClose={onClose} />);
  return { onChoose, onClose };
}

it("opens as a popup with the room type and both choices", async () => {
  await mount();
  expect(screen.getByText("Create configuration")).toBeTruthy();
  expect(screen.getByText("Double Sharing")).toBeTruthy();
  expect(screen.getByLabelText("Use existing configuration")).toBeTruthy();
  expect(screen.getByLabelText("Start from scratch")).toBeTruthy();
});

it("starts from scratch without a source", async () => {
  const { onChoose } = await mount();
  await fireEvent.press(screen.getByLabelText("Start from scratch"));
  expect(onChoose).toHaveBeenCalledWith();
});

it("lists existing configurations, hands back the one picked, and goes back", async () => {
  const { onChoose } = await mount();
  await fireEvent.press(screen.getByLabelText("Use existing configuration"));
  expect(screen.getByLabelText("AC Balcony")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Back"));
  expect(screen.getByLabelText("Start from scratch")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Use existing configuration"));
  await fireEvent.press(screen.getByLabelText("AC Balcony"));
  expect(onChoose).toHaveBeenCalledWith("balcony");
});
