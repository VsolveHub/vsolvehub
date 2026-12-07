import { fireEvent, render, screen } from "@testing-library/react-native";
import { Button, Select } from "./stays-controls";

it("opens a labelled room selector and returns the selected value", async () => {
  const onChange = jest.fn();
  await render(<Select placeholder="Room type" value="single" options={[{ value: "single", label: "Single Room" }, { value: "other", label: "Other" }]} onChange={onChange} />);
  await fireEvent.press(screen.getByRole("button", { name: "Room type" }));
  await fireEvent.press(screen.getByText("Other"));
  expect(onChange).toHaveBeenCalledWith({ target: { value: "other" } });
});
it("blocks actions while saving and exposes the busy state", async () => {
  const action = jest.fn();
  await render(<Button loading loadingLabel="Saving" onPress={action}>Create room type</Button>);
  const button = screen.getByRole("button");
  expect(button.props.accessibilityState).toEqual(expect.objectContaining({ busy: true, disabled: true }));
  await fireEvent.press(button);
  expect(action).not.toHaveBeenCalled();
});
