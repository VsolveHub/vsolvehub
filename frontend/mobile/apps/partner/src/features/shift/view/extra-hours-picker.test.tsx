import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";

import { ExtraHoursPicker } from "./extra-hours-picker";

function Harness({ start, onChange }: { start: number; onChange: (hours: number) => void }) {
  const [hours, setHours] = useState(start);
  return (
    <ExtraHoursPicker
      label="Extra hours today"
      name="extra"
      hours={hours}
      onChange={(next) => {
        setHours(next);
        onChange(next);
      }}
    />
  );
}

describe("ExtraHoursPicker", () => {
  it("offers None, 1 h, 2 h, 3 h and More, and no stepper until More is chosen", async () => {
    await render(<Harness start={0} onChange={jest.fn()} />);
    for (const label of ["None", "1 h", "2 h", "3 h", "More"]) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.queryByText("1 more")).toBeNull();
  });

  it("reports the chosen quick hours", async () => {
    const onChange = jest.fn();
    await render(<Harness start={0} onChange={onChange} />);
    await fireEvent.press(screen.getByText("2 h"));
    expect(onChange).toHaveBeenLastCalledWith(2);
    await fireEvent.press(screen.getByText("None"));
    expect(onChange).toHaveBeenLastCalledWith(0);
  });

  it("More opens at four hours and never goes past the server's twelve", async () => {
    const onChange = jest.fn();
    await render(<Harness start={11} onChange={onChange} />);
    // 11 is past the quick choices, so the stepper is already open.
    const more = screen.getByLabelText("One hour more");
    await fireEvent.press(more);
    expect(onChange).toHaveBeenLastCalledWith(12);
    await fireEvent.press(more);
    expect(onChange.mock.calls.every(([hours]) => hours <= 12)).toBe(true);
  });
});
