import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../../i18n/catalogs";
import { EMPTY_COMMERCIAL_ESTIMATE, type LabourLineDraft } from "../../model/commercial-estimate-draft";
import { CustomLabourSheet, LabourRow, LabourStep } from "./labour-step";

jest.mock("./parts", () => {
  const { Pressable, Text, View } = require("react-native");
  return {
    AddRow: ({ label, onClick }: { label: string; onClick: () => void }) => (
      <Pressable accessibilityRole="button" onPress={onClick}>
        <Text>{label}</Text>
      </Pressable>
    ),
    MoneyPad: ({ title, onDone, onChange, children }: any) => (
      <View>
        <Text>{title}</Text>
        {children}
        <Pressable accessibilityLabel="set-rate" onPress={() => onChange(80000)} />
        <Pressable accessibilityLabel="done" onPress={onDone} />
      </View>
    ),
  };
});

const line: LabourLineDraft = {
  id: "l1",
  role: "Electrician",
  team: "",
  memberCount: 2,
  dayCount: 1,
  ratePaisePerDay: 80000,
  workItemId: null,
};

function wrap(node: React.ReactNode) {
  return render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      {node}
    </I18nProvider>,
  );
}

describe("LabourStep", () => {
  it("shows the empty note and lets the vendor add a role", async () => {
    const onAddRole = jest.fn();
    const screen = await wrap(
      <LabourStep
        draft={EMPTY_COMMERCIAL_ESTIMATE}
        entries={[]}
        loading={false}
        loadError={null}
        onRetry={jest.fn()}
        rateCardUnavailable={false}
        onToggle={jest.fn()}
        onChange={jest.fn()}
        onRemove={jest.fn()}
        onRate={jest.fn()}
        onAddRole={onAddRole}
      />,
    );
    await fireEvent.press(screen.getByText("Add a role"));
    expect(onAddRole).toHaveBeenCalled();
  });

  it("lists a custom role and removes it on toggle", async () => {
    const onRemove = jest.fn();
    const screen = await wrap(
      <LabourStep
        draft={{ ...EMPTY_COMMERCIAL_ESTIMATE, labourLines: [line] }}
        entries={[]}
        loading={false}
        loadError={null}
        onRetry={jest.fn()}
        rateCardUnavailable={false}
        onToggle={jest.fn()}
        onChange={jest.fn()}
        onRemove={onRemove}
        onRate={jest.fn()}
        onAddRole={jest.fn()}
      />,
    );
    expect(screen.getByText("Electrician")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Remove Electrician"));
    expect(onRemove).toHaveBeenCalledWith("l1");
  });
});

describe("LabourRow", () => {
  it("calls onRate when the rate is tapped", async () => {
    const onRate = jest.fn();
    const screen = await wrap(
      <LabourRow name="Helper" line={null} rateLabel="Set rate" onToggle={jest.fn()} onChange={jest.fn()} onRate={onRate} />,
    );
    await fireEvent.press(screen.getByText("Set rate"));
    expect(onRate).toHaveBeenCalled();
  });
});

describe("CustomLabourSheet", () => {
  it("does not add without a name, then adds with name and rate", async () => {
    const onAdd = jest.fn();
    const screen = await wrap(<CustomLabourSheet onAdd={onAdd} onClose={jest.fn()} newId={() => "role-1"} />);
    await fireEvent.press(screen.getByLabelText("done"));
    expect(onAdd).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByPlaceholderText("e.g. Electrician, Helper"), "Fitter");
    await fireEvent.press(screen.getByLabelText("set-rate"));
    await fireEvent.press(screen.getByLabelText("done"));
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ id: "role-1", role: "Fitter", memberCount: 1, dayCount: 1, ratePaisePerDay: 80000 }),
    );
  });
});
