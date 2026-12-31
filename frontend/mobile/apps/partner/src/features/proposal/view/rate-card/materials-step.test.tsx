import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../../i18n/catalogs";
import { MaterialSheet, MaterialsStep } from "./materials-step";

jest.mock("./parts", () => {
  const { Pressable, Text } = require("react-native");
  return {
    AddRow: ({ label, onClick }: { label: string; onClick: () => void }) => (
      <Pressable accessibilityRole="button" onPress={onClick}>
        <Text>{label}</Text>
      </Pressable>
    ),
    DecimalStepper: ({ name, value, onChange }: any) => (
      <Pressable accessibilityLabel={`qty ${name}`} onPress={() => onChange("3")}>
        <Text>{value}</Text>
      </Pressable>
    ),
  };
});

const row = { title: "Cable", spec: "2.5 sqmm", unit: "m", quantity: "10", note: "" };

function wrap(node: React.ReactNode) {
  return render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      {node}
    </I18nProvider>,
  );
}

function step(over: Partial<React.ComponentProps<typeof MaterialsStep>> = {}) {
  return (
    <MaterialsStep
      rows={[row]}
      waiting={false}
      tier=""
      labourWise={false}
      partnerTurnkey={false}
      onTier={jest.fn()}
      onQuantity={jest.fn()}
      onRemove={jest.fn()}
      onAdd={jest.fn()}
      {...over}
    />
  );
}

describe("MaterialsStep", () => {
  it("changes quantity and removes a row", async () => {
    const onQuantity = jest.fn();
    const onRemove = jest.fn();
    const screen = await wrap(step({ onQuantity, onRemove }));
    await fireEvent.press(screen.getByLabelText("qty Cable"));
    expect(onQuantity).toHaveBeenCalledWith(row, "3");
    await fireEvent.press(screen.getByLabelText("Remove Cable"));
    expect(onRemove).toHaveBeenCalledWith(row);
  });

  it("picks a brand tier, and tapping it again clears it", async () => {
    const onTier = jest.fn();
    const first = await wrap(step({ onTier }));
    await fireEvent.press(first.getByLabelText("Standard"));
    expect(onTier).toHaveBeenCalledWith("STANDARD");
    const second = await wrap(step({ onTier, tier: "PREMIUM" }));
    await fireEvent.press(second.getByLabelText("Premium"));
    expect(onTier).toHaveBeenCalledWith("");
  });

  it("hides the tier choice when the partner supplies the materials", async () => {
    const screen = await wrap(step({ partnerTurnkey: true }));
    expect(screen.queryByLabelText("Standard")).toBeNull();
  });
});

describe("MaterialSheet", () => {
  it("preserves the material while choosing a custom unit", async () => {
    const onAdd = jest.fn();
    const screen = await wrap(<MaterialSheet onAdd={onAdd} onClose={jest.fn()} />);
    await fireEvent.changeText(screen.getByTestId("material-title"), "Wire");
    await fireEvent.press(screen.getByLabelText("Choose unit"));
    await fireEvent.press(screen.getByText("Other"));
    await fireEvent.changeText(screen.getByTestId("material-unit"), " spools ");
    await fireEvent.press(screen.getByText("Add"));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ title: "Wire", unit: "spools" }));
  });

  it("needs a name, then adds the row", async () => {
    const onAdd = jest.fn();
    const screen = await wrap(<MaterialSheet onAdd={onAdd} onClose={jest.fn()} />);
    await fireEvent.press(screen.getByText("Add"));
    expect(onAdd).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId("material-title"), " Pipe ");
    await fireEvent.press(screen.getByLabelText("Choose unit"));
    await fireEvent.press(screen.getByText("Metres"));
    expect(screen.queryByTestId("material-unit")).toBeNull();
    await fireEvent.press(screen.getByText("Add"));
    expect(onAdd).toHaveBeenCalledWith({ title: "Pipe", spec: "", unit: "m", quantity: "1", note: "" });
  });
});
