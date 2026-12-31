import { fireEvent, render } from "@testing-library/react-native";
import { Text } from "@vsolve/mobile-ui";
import { Check, History, Info, Package, X } from "lucide-react-native";
import { Dimensions } from "react-native";

import {
  BookingCard, BookingTabs, BottomBar, CancelReasons, Chips, CodePanel, DriverCard,
  Empty, Header, HeaderButton, Line, LinkButton, Loading, MainButton, Note, Path,
  ProblemState, Result, StarPicker, VehicleOption,
} from "./index";

afterEach(() => jest.restoreAllMocks());

function windowSize(width: number, fontScale: number) {
  jest.spyOn(Dimensions, "get").mockReturnValue({ width, height: 740, fontScale, scale: 2 });
}

it("keeps the supplied header actions and does not add a support destination", async () => {
  const back = jest.fn();
  const history = jest.fn();
  const view = await render(
    <Header title="Your bookings" onBack={back} actions={<HeaderButton label="History" icon={History} onPress={history} />} />,
  );
  expect(view.getAllByRole("button")).toHaveLength(2);
  await fireEvent.press(view.getByLabelText("History"));
  await fireEvent.press(view.getByLabelText("Back"));
  expect(history).toHaveBeenCalledTimes(1);
  expect(back).toHaveBeenCalledTimes(1);
});

it.each([[360, 1.3], [393, 1], [412, 1.3]])("keeps the full address, price and code at width %i and text scale %f", async (width, scale) => {
  windowSize(width, scale);
  const address = "Apartment 12, West entrance, Community Centre opposite the station";
  const fee = "₹12,34,567.89";
  const view = await render(
    <BookingCard status={<Text>Upcoming</Text>}>
      <Path stops={[{ key: "a", title: address, detail: "North gate", time: "12:30 PM" }, { key: "b", title: "Main entrance" }]} />
      <Line label="Estimated fare including taxes" value={fee} strong />
      <CodePanel title="Pickup PIN" detail="At pickup" code="0123" />
    </BookingCard>,
  );
  for (const text of [address, fee, "0123", "12:30 PM"]) {
    expect(view.getByText(text).props.numberOfLines).toBeUndefined();
  }
  expect(view.getByLabelText("Pickup PIN 0 1 2 3. At pickup")).toBeTruthy();
});

it("keeps disabled vehicle, time, booking, and cancellation actions inert", async () => {
  const press = jest.fn();
  const view = await render(
    <>
      <VehicleOption disabled selected={false} onPress={press} label="Cab" image={null} title="Cab" />
      <Chips label="Time" options={[{ value: "1", label: "1 PM", disabled: true }]} chosen={null} onChoose={press} />
      <CancelReasons pending reasons={[{ code: "reason", label: "Cancel" }]} onReason={press} />
      <BottomBar><MainButton disabled onPress={press}>Continue</MainButton></BottomBar>
    </>,
  );
  for (const button of [...view.getAllByRole("radio"), ...view.getAllByRole("button")]) {
    expect(button).toBeDisabled();
    await fireEvent.press(button);
  }
  expect(press).not.toHaveBeenCalled();
});

it("forwards tab, contact, reason and rating selections without replacing their values", async () => {
  const select = jest.fn();
  const contact = jest.fn();
  const view = await render(
    <>
      <BookingTabs
        label="Bookings" chosen="past" onChoose={select}
        options={[{ value: "past", label: "Past" }, { value: "next", label: "Upcoming" }]}
      />
      <DriverCard contacts={<LinkButton label="Call" onPress={contact} />}><Text>Captain</Text></DriverCard>
      <CancelReasons pending={false} reasons={[{ code: "LATE", label: "Late" }]} onReason={select} />
      <StarPicker label="Rating" describe={(n) => String(n)} stars={0} onChange={select} />
    </>,
  );
  expect(view.getByRole("tab", { selected: true })).toHaveTextContent("Past");
  await fireEvent.press(view.getByText("Upcoming"));
  await fireEvent.press(view.getByText("Call"));
  await fireEvent.press(view.getByText("Late"));
  await fireEvent.press(view.getByLabelText("4"));
  expect(select.mock.calls).toEqual([["next"], ["LATE"], [4]]);
  expect(contact).toHaveBeenCalledTimes(1);
});

it("keeps loading, empty, offline and error recovery explicit", async () => {
  const retry = jest.fn();
  const view = await render(<Loading label="Loading bookings" />);
  expect(view.getByLabelText("Loading bookings")).toBeTruthy();
  await view.rerender(<Empty icon={Package} title="No bookings" detail="Nothing upcoming" />);
  expect(view.getByText("Nothing upcoming")).toBeTruthy();
  for (const offline of [true, false]) {
    const message = offline ? "Offline" : "Could not load";
    await view.rerender(<ProblemState offline={offline} title="Bookings" message={message} actionLabel="Retry" onAction={retry} />);
    expect(view.getByText(message)).toBeTruthy();
    await fireEvent.press(view.getByText("Retry"));
  }
  expect(retry).toHaveBeenCalledTimes(2);
});

it("announces the caller's outcome and notice", async () => {
  const view = await render(<Note>Notice</Note>);
  expect(view.getByText("Notice")).toBeTruthy();
  for (const tone of ["good", "info", "warn", "bad"] as const) {
    await view.rerender(<Result tone={tone} title={tone} icon={tone === "good" ? Check : tone === "bad" ? X : Info} detail="Details" />);
    expect(view.getByRole("header")).toHaveTextContent(tone);
    expect(view.getByText("Details")).toBeTruthy();
  }
});
