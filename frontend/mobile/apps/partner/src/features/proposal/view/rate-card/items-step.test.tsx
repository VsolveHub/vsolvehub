import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import type { CommercialEstimateDraft, PriceBookEntry } from "@/features/proposal/model/commercial-estimate-draft";

import { CustomItemSheet, ItemsStep, iconForGroup } from "./items-step";

// The shared pieces live in ./parts and have their own tests; here they are thin stand-ins.
jest.mock("./parts", () => {
  const { Pressable, Text: RNText, View } = require("react-native");
  return {
    unitShort: (unit: string) => unit,
    AddRow: ({ label, onClick }: { label: string; onClick: () => void }) => (
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onClick}>
        <RNText>{label}</RNText>
      </Pressable>
    ),
    InlineQuantityControl: ({ label, value, onChange, incrementLabel }: any) => (
      <View accessibilityLabel={label}>
        <RNText>{`qty ${value}`}</RNText>
        <Pressable accessibilityRole="button" accessibilityLabel={incrementLabel} onPress={() => onChange(value + 1)}>
          <RNText>+</RNText>
        </Pressable>
      </View>
    ),
    MoneyPad: ({ title, onChange, onDone, children }: any) => (
      <View>
        <RNText>{title}</RNText>
        {children}
        <Pressable accessibilityRole="button" accessibilityLabel="set-rate" onPress={() => onChange(50_000)}>
          <RNText>set</RNText>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="done" onPress={onDone}>
          <RNText>done</RNText>
        </Pressable>
      </View>
    ),
  };
});

const catalog = {
  "proposal.ratecard.addWork": "Add work item",
  "proposal.ratecard.setRate": "Set rate",
  "proposal.ratecard.oneMore": "One more {name}",
  "proposal.ratecard.somethingNotListed": "Something not listed",
  "proposal.ratecard.customItem": "Custom item",
  "proposal.ratecard.custom": "Custom",
  "proposal.ratecard.notInCatalogue": "Not in your catalogue",
  "proposal.ratecard.noCatalogueItems": "No catalogue items",
  "proposal.ratecard.groupOther": "Other",
  "proposal.ratecard.sheet.nameItem": "Name the item",
};

function entry(id: string, name: string, group: string | undefined): PriceBookEntry {
  return {
    work_item: { id, name, group, unit: "each" },
    partner_rate_paise: 10_000,
    reference_rate_paise: 9_000,
    floor_paise: null,
    ceiling_paise: null,
  } as unknown as PriceBookEntry;
}

const emptyDraft = { itemLines: [], labourLines: [] } as unknown as CommercialEstimateDraft;

function props(over: Partial<React.ComponentProps<typeof ItemsStep>> = {}): React.ComponentProps<typeof ItemsStep> {
  return {
    draft: emptyDraft,
    entries: [entry("w1", "Light point", "Points"), entry("w2", "Main board", "Boards")],
    loading: false,
    loadError: null,
    onRetry: jest.fn(),
    rateCardUnavailable: false,
    lineErrors: null,
    onQuickSet: jest.fn(),
    onQuantity: jest.fn(),
    onRate: jest.fn(),
    onCustomQuantity: jest.fn(),
    onCustomRate: jest.fn(),
    onAddCustom: jest.fn(),
    ...over,
  };
}

function wrap(node: React.ReactNode) {
  return (
    <I18nProvider locale="en-IN" catalog={catalog}>
      {node}
    </I18nProvider>
  );
}

describe("ItemsStep", () => {
  it("offers a single direct add action when the catalogue and draft are empty", async () => {
    const p = props({ entries: [] });
    const screen = await render(wrap(<ItemsStep {...p} />));
    expect(screen.queryByText("Something not listed")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Add work item" }));
    expect(p.onAddCustom).toHaveBeenCalledTimes(1);
  });

  it("shows the first group's items and switches group on tap", async () => {
    const screen = await render(wrap(<ItemsStep {...props()} />));
    expect(screen.getByText("Light point")).toBeTruthy();
    expect(screen.queryByText("Main board")).toBeNull();
    await fireEvent.press(screen.getByRole("tab", { name: "Boards" }));
    expect(screen.getByText("Main board")).toBeTruthy();
  });

  it("reports a quantity change and a rate tap for a catalogue row", async () => {
    const p = props();
    const screen = await render(wrap(<ItemsStep {...p} />));
    await fireEvent.press(screen.getByRole("button", { name: "One more Light point" }));
    expect(p.onQuantity).toHaveBeenCalledWith(p.entries[0], 1);
    await fireEvent.press(screen.getByText(/\/each$/));
    expect(p.onRate).toHaveBeenCalledWith(p.entries[0]);
  });

  it("lists custom items under their own heading and opens the add sheet", async () => {
    const p = props({
      draft: {
        itemLines: [
          { id: "c1", category: "", title: "Chasing wall", unit: "each", quantity: "2", ratePaise: null, workItemId: null, isCustom: true },
        ],
        labourLines: [],
      } as unknown as CommercialEstimateDraft,
    });
    const screen = await render(wrap(<ItemsStep {...p} />));
    expect(screen.getByText("Not in your catalogue")).toBeTruthy();
    expect(screen.getByText("Chasing wall")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Something not listed" }));
    expect(p.onAddCustom).toHaveBeenCalled();
  });

  it("shows the server's refusal beside the line it names", async () => {
    const p = props({
      draft: {
        itemLines: [
          { id: "wi-w1", category: "", title: "Light point", unit: "each", quantity: "1", ratePaise: 10_000, workItemId: "w1", isCustom: false },
        ],
        labourLines: [],
      } as unknown as CommercialEstimateDraft,
      lineErrors: { message: "Rate is outside your range", itemLineIds: ["wi-w1"], kind: "rate" },
    });
    const screen = await render(wrap(<ItemsStep {...p} />));
    expect(screen.getByText("Rate is outside your range")).toBeTruthy();
  });

  it("shows an honest error with a retry when the rate card fails to load", async () => {
    const p = props({ loadError: new Error("down") });
    const screen = await render(wrap(<ItemsStep {...p} />));
    await fireEvent.press(screen.getByText("common.tryAgain"));
    expect(p.onRetry).toHaveBeenCalled();
  });

  it("picks an icon per group and falls back to a spanner", () => {
    expect(iconForGroup("Points")).toBe(iconForGroup(" points "));
    expect(iconForGroup("Unknown")).toBe(iconForGroup(undefined));
  });
});

describe("CustomItemSheet", () => {
  it("asks for a name before adding", async () => {
    const onAdd = jest.fn();
    const screen = await render(wrap(<CustomItemSheet onAdd={onAdd} onClose={jest.fn()} newId={() => "custom-1"} />));
    await fireEvent.press(screen.getByRole("button", { name: "set-rate" }));
    await fireEvent.press(screen.getByRole("button", { name: "done" }));
    expect(screen.getByText("Name the item")).toBeTruthy();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("adds a custom line once it has a name and a rate", async () => {
    const onAdd = jest.fn();
    const screen = await render(wrap(<CustomItemSheet onAdd={onAdd} onClose={jest.fn()} newId={() => "custom-1"} />));
    await fireEvent.changeText(screen.getByTestId("custom-item-title"), "  Chasing wall ");
    await fireEvent.press(screen.getByRole("button", { name: "set-rate" }));
    await fireEvent.press(screen.getByRole("button", { name: "done" }));
    expect(onAdd).toHaveBeenCalledWith({
      id: "custom-1",
      category: "",
      title: "Chasing wall",
      unit: "each",
      quantity: "1",
      ratePaise: 50_000,
      workItemId: null,
      isCustom: true,
    });
  });
});
