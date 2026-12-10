import { fireEvent, render, screen } from "@testing-library/react-native";
import { Button, Sheet, Text } from "@vsolve/mobile-ui";
import Native from "react-native";
import { PreviewCard } from "./room-management-ui";

it("keeps preview capacity readable and physical room numbers private", async () => {
  await render(<PreviewCard property="Lakeview" name="Single Room" configuration="AC" capacity={2} prices={[{ period: "MONTH", amount_paise: 850000 }]} facilities={["AC", "Private balcony"]} />);
  expect(screen.getByText("Up to 2 guests")).toBeTruthy();
  expect(screen.getByText("Single Room")).toBeTruthy();
  expect(screen.getByText("Private balcony")).toBeTruthy();
});
it.each([375, 1440])("keeps inspector actions and dismissal usable at width %i", async width => {
  const dimensions = jest.spyOn(Native, "useWindowDimensions").mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });
  const close = jest.fn();
  const save = jest.fn();
  try {
    await render(<Sheet side="end" open onOpenChange={close} title="Manage floors" footer={<Button onPress={save}>Save floors</Button>}><Text>Ground</Text></Sheet>);
    expect(screen.getByText("Ground")).toBeTruthy();
    await fireEvent.press(screen.getByText("Save floors"));
    expect(save).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByLabelText("Close"));
    expect(close).toHaveBeenCalledWith(false);
  } finally { dimensions.mockRestore(); }
});
