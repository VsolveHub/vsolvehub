import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { ModeStep } from "./mode-step";

const catalog = {
  "proposal.ratecard.step.mode": "How do you price?",
  "proposal.ratecard.mode.itemWise": "Per point",
  "proposal.ratecard.mode.itemWiseDetail": "Count the work items",
  "proposal.ratecard.mode.itemWiseTurnkey": "Count the work items, we supply materials",
  "proposal.ratecard.mode.labourWise": "People and days",
  "proposal.ratecard.mode.labourWiseDetail": "Count the crew",
  "proposal.ratecard.mode.labourWiseTurnkey": "Count the crew, we supply materials",
  "proposal.ratecard.mode.turnkeyTitle": "You supply the materials",
  "proposal.ratecard.mode.turnkeyMessage": "Materials are in your price.",
};

async function show(props: Partial<React.ComponentProps<typeof ModeStep>> = {}) {
  const onChange = jest.fn();
  const screen = await render(
    <I18nProvider locale="en-IN" catalog={catalog}>
      <ModeStep value={null} partnerTurnkey={false} onChange={onChange} {...props} />
    </I18nProvider>,
  );
  return { screen, onChange };
}

describe("ModeStep", () => {
  it("offers both ways to price and reports the tapped one", async () => {
    const { screen, onChange } = await show();
    await fireEvent.press(screen.getByRole("radio", { name: "Per point" }));
    expect(onChange).toHaveBeenCalledWith("ITEM_WISE");
    await fireEvent.press(screen.getByRole("radio", { name: "People and days" }));
    expect(onChange).toHaveBeenCalledWith("LABOUR_WISE");
    expect(screen.queryByText("You supply the materials")).toBeNull();
  });

  it("marks the chosen mode", async () => {
    const { screen } = await show({ value: "LABOUR_WISE" });
    expect(screen.getByRole("radio", { name: "People and days" })).toHaveProp("accessibilityState", { checked: true });
    expect(screen.getByRole("radio", { name: "Per point" })).toHaveProp("accessibilityState", { checked: false });
  });

  it("explains turnkey materials and uses the turnkey details", async () => {
    const { screen } = await show({ partnerTurnkey: true });
    expect(screen.getByText("You supply the materials")).toBeTruthy();
    expect(screen.getByText("Count the work items, we supply materials")).toBeTruthy();
    expect(screen.queryByText("Count the work items")).toBeNull();
  });
});
