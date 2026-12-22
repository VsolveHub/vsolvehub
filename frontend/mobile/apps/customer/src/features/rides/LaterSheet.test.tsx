import { fireEvent, render } from "@testing-library/react-native";

import { LaterSheet } from "./LaterSheet";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const LIMITS = { min_minutes: 60, max_days: 7, step_minutes: 15 };
/** Saturday 28 November 2026, 10:07 on the phone's own clock. */
const NOW = new Date(2026, 10, 28, 10, 7);

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});
afterEach(() => jest.useRealTimers());

async function open(props: Partial<React.ComponentProps<typeof LaterSheet>> = {}) {
  const onChange = jest.fn();
  const onOpenChange = jest.fn();
  const view = await render(
    <LaterSheet open onOpenChange={onOpenChange} limits={LIMITS} value={null} onChange={onChange} {...props} />,
  );
  return { view, onChange, onOpenChange };
}

describe("the Later sheet", () => {
  it("asks when, starting on Later with the first time, as the preview does", async () => {
    const { view } = await open();

    expect(view.getByText("When do you need a ride?")).toBeTruthy();
    expect(view.getByRole("radio", { name: "Later" }).props.accessibilityState).toMatchObject({ checked: true });
    expect(view.getByText("Set pickup · Sat 28 · 11:15 AM")).toBeTruthy();
  });

  it("books now from Now", async () => {
    const { view, onChange, onOpenChange } = await open();
    await fireEvent.press(view.getByText("Now"));

    expect(view.getByText("We'll start looking for a captain as soon as you book.")).toBeTruthy();
    await fireEvent.press(view.getByText("Ride now"));

    expect(onChange).toHaveBeenCalledWith(null);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("offers the server's days and the first time, and sets it", async () => {
    const { view, onChange } = await open();

    expect(view.getByLabelText("Today")).toBeTruthy();
    expect(view.getByLabelText("Sat 5")).toBeTruthy();
    expect(view.getByText("Available every 15 minutes, from 1 hour to 7 days ahead.")).toBeTruthy();
    await fireEvent.press(view.getByText("Set pickup · Sat 28 · 11:15 AM"));

    expect(onChange).toHaveBeenCalledWith(new Date(2026, 10, 28, 11, 15));
  });

  it("keeps the chosen clock time when the day changes", async () => {
    const { view, onChange } = await open({ value: new Date(2026, 10, 28, 18, 30) });

    await fireEvent.press(view.getByLabelText("Mon 30"));
    await fireEvent.press(view.getByText("Set pickup · Mon 30 · 6:30 PM"));

    expect(onChange).toHaveBeenCalledWith(new Date(2026, 10, 30, 18, 30));
  });

  it("opens the time list from the field and closes it on a pick", async () => {
    const { view } = await open({ value: new Date(2026, 10, 29, 9, 0) });

    await fireEvent.press(view.getByLabelText("Pickup time, 9:00 AM"));
    await fireEvent.press(view.getByText("9:45 AM"));

    expect(view.queryByText("9:30 AM")).toBeNull();
    expect(view.getByText("Set pickup · Sun 29 · 9:45 AM")).toBeTruthy();
  });

  it("asks only for a time for a return", async () => {
    const { view } = await open({ allowNow: false, title: "Return", from: new Date(2026, 10, 29, 8, 0) });

    expect(view.queryByText("Now")).toBeNull();
    expect(view.getByText("Return time")).toBeTruthy();
    expect(view.getByText("Set return · Sun 29 · 9:00 AM")).toBeTruthy();
  });
});
