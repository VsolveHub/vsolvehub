import { act, render, userEvent } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ActionBar, actionBarLayout } from "./action-bar";
import { Badge } from "./badge";
import { Button } from "./button";
import { ConfirmProvider, useConfirm } from "./confirm";
import { AppHeader } from "./header";
import { I18nProvider } from "./i18n";
import { ListCard, ListCardMedia } from "./list-card";
import { Screen } from "./screen";
import { Tabs } from "./tabs";
import { Input } from "./input";
import { FontScaleCap, MAX_FONT_SCALE, Text } from "./text";
import { isCompactLayout } from "./use-compact-layout";

/** A 360dp Android phone with a status bar and gesture navigation. */
const PHONE = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, left: 0, right: 0, bottom: 16 },
};

describe("Text", () => {
  it("follows the phone's text size only up to the cap, unless a screen asks otherwise", async () => {
    const view = await render(
      <>
        <Text>Capped</Text>
        <Text maxFontSizeMultiplier={2}>Own cap</Text>
      </>,
    );
    expect(view.getByText("Capped").props.maxFontSizeMultiplier).toBe(MAX_FONT_SCALE);
    expect(view.getByText("Own cap").props.maxFontSizeMultiplier).toBe(2);
  });

  it("uses the website's size inside FontScaleCap, for text and inputs", async () => {
    const view = await render(
      <FontScaleCap max={1}>
        <Text>Website size</Text>
        <Text maxFontSizeMultiplier={2}>Own cap</Text>
        <Input placeholder="Search" />
      </FontScaleCap>,
    );
    expect(view.getByText("Website size").props.maxFontSizeMultiplier).toBe(1);
    expect(view.getByText("Own cap").props.maxFontSizeMultiplier).toBe(2);
    expect(view.getByPlaceholderText("Search").props.maxFontSizeMultiplier).toBe(1);
  });
});

describe("isCompactLayout", () => {
  it("is compact on narrow phones and with large text", () => {
    expect(isCompactLayout(360, 1)).toBe(true);
    expect(isCompactLayout(393, 1)).toBe(true);
    expect(isCompactLayout(412, 1)).toBe(false);
    expect(isCompactLayout(412, 1.3)).toBe(true);
  });
});

describe("Action bar layout", () => {
  it.each([
    [320, 528, 1, true, true],
    [360, 756, 1, false, true],
    [393, 762, 1.2, true, true],
    [412, 820, 1.8, true, false],
    [720, 320, 1, false, false],
    [768, 980, 1.3, false, true],
  ] as const)("fits %i × %i at %f scale", (width, height, fontScale, stack, sticky) => {
    expect(actionBarLayout(width, height, fontScale)).toEqual({ stack, sticky });
  });
});

describe("ListCard", () => {
  it("shows the whole title, the status and the detail, with no line limit", async () => {
    const onPress = jest.fn();
    const user = userEvent.setup();
    const title = "Construction labour for a three-floor house extension";
    const view = await render(
      <ListCard
        accessibilityRole="button"
        accessibilityLabel="Open booking"
        onPress={onPress}
        media={<ListCardMedia><Text>photo</Text></ListCardMedia>}
        status={<Badge>Not sent yet</Badge>}
        title={title}
        detail="Finish and send"
        amount={<Text>₹499</Text>}
      />,
    );
    const titleText = view.getByText(title);
    expect(titleText.props.numberOfLines).toBeUndefined();
    expect(view.getByText("Not sent yet")).toBeTruthy();
    expect(view.getByText("Finish and send")).toBeTruthy();
    expect(view.getByText("₹499")).toBeTruthy();
    await user.press(view.getByRole("button", { name: "Open booking" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("Tabs", () => {
  it("names each tab with its count and reports the chosen one", async () => {
    const onSelect = jest.fn();
    const user = userEvent.setup();
    const view = await render(
      <Tabs
        label="Booking status"
        selected="active"
        onSelect={onSelect}
        items={[
          { key: "active", label: "Upcoming & Active", count: 12 },
          { key: "past", label: "Past", count: 0 },
          { key: "cancelled", label: "Cancelled", count: 3 },
        ]}
      />,
    );
    expect(view.getByRole("tab", { name: "Upcoming & Active 12" }).props.accessibilityState).toEqual({
      selected: true,
    });
    await user.press(view.getByRole("tab", { name: "Cancelled 3" }));
    expect(onSelect).toHaveBeenCalledWith("cancelled");
  });
});

describe("AppHeader", () => {
  it("goes back from the back control and shows the title in full", async () => {
    const onBack = jest.fn();
    const user = userEvent.setup();
    const view = await render(<AppHeader title="Your bookings" subtitle="12 active" onBack={onBack} />);
    expect(view.getByText("Your bookings").props.numberOfLines).toBeUndefined();
    expect(view.getByRole("header", { name: "Your bookings" })).toBeTruthy();
    expect(view.getByText("12 active")).toBeTruthy();
    await user.press(view.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("has no back control when there is nowhere to go back to", async () => {
    const view = await render(<AppHeader title="Home" />);
    expect(view.queryByRole("button", { name: "Back" })).toBeNull();
  });
});

describe("Screen and ActionBar", () => {
  it("puts the header, the body and the action bar on the screen", async () => {
    const view = await render(
      <SafeAreaProvider initialMetrics={PHONE}>
      <Screen
        scroll
        header={<AppHeader title="Your cart" />}
        footer={
          <ActionBar label="Amount to pay" amount="₹1,299" caption="You pay only after the visit">
            <Button block>Continue</Button>
          </ActionBar>
        }
      >
        <Text>Cart items</Text>
      </Screen>
      </SafeAreaProvider>,
    );
    expect(view.getByText("Your cart")).toBeTruthy();
    expect(view.getByText("Cart items")).toBeTruthy();
    expect(view.getByText("Amount to pay")).toBeTruthy();
    expect(view.getByText("₹1,299")).toBeTruthy();
    expect(view.getByRole("button", { name: "Continue" })).toBeTruthy();
    expect(view.getByText("You pay only after the visit")).toBeTruthy();
  });
});

describe("useConfirm", () => {
  function Asker({ onAnswer }: { onAnswer: (confirmed: boolean) => void }) {
    const confirm = useConfirm();
    return (
      <Button
        onPress={async () =>
          onAnswer(
            await confirm({
              title: "Cancel this booking?",
              message: "The professional is told at once.",
              confirmLabel: "Cancel booking",
              cancelLabel: "Keep booking",
              destructive: true,
            }),
          )
        }
      >
        Ask
      </Button>
    );
  }

  it("is true when the person confirms", async () => {
    const onAnswer = jest.fn();
    const user = userEvent.setup();
    const view = await render(
      <ConfirmProvider>
        <Asker onAnswer={onAnswer} />
      </ConfirmProvider>,
    );
    await user.press(view.getByRole("button", { name: "Ask" }));
    expect(view.getByText("The professional is told at once.")).toBeTruthy();
    await user.press(view.getByRole("button", { name: "Cancel booking" }));
    await act(async () => {});
    expect(onAnswer).toHaveBeenCalledWith(true);
  });

  it("is false when the person goes back", async () => {
    const onAnswer = jest.fn();
    const user = userEvent.setup();
    const view = await render(
      <ConfirmProvider>
        <Asker onAnswer={onAnswer} />
      </ConfirmProvider>,
    );
    await user.press(view.getByRole("button", { name: "Ask" }));
    await user.press(view.getByRole("button", { name: "Keep booking" }));
    await act(async () => {});
    expect(onAnswer).toHaveBeenCalledWith(false);
  });
});

describe("Text in the partner's language", () => {
  const source = { "screens.waiting": "Waiting on the customer" };
  const telugu = { "screens.waiting": "కస్టమర్ కోసం వెయిట్ చేస్తున్నాం" };

  it("shows English that comes from a model in the chosen language", async () => {
    const status = "Waiting on the customer"; // as a model would hand it over
    const view = await render(
      <I18nProvider locale="te-IN" catalog={telugu} source={source}>
        <Text>{status}</Text>
        <Button>{status}</Button>
      </I18nProvider>,
    );
    expect(view.getAllByText("కస్టమర్ కోసం వెయిట్ చేస్తున్నాం")).toHaveLength(2);
    expect(view.queryByText("Waiting on the customer")).toBeNull();
  });

  it("leaves English alone in English, and text the catalog does not have", async () => {
    const view = await render(
      <I18nProvider locale="en-IN" catalog={source} source={source}>
        <Text>Waiting on the customer</Text>
        <Text>Ravi Kumar</Text>
      </I18nProvider>,
    );
    expect(view.getByText("Waiting on the customer")).toBeTruthy();
    expect(view.getByText("Ravi Kumar")).toBeTruthy();
  });
});
