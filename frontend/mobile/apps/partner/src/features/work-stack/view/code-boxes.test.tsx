import { I18nProvider } from "@vsolve/mobile-ui";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";

import { catalogs } from "@/i18n/catalogs";

import { CodeBoxes, typedText, wrongCodeMessage } from "./code-boxes";

function Harness({ onComplete }: { onComplete: (code: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]} source={catalogs["en-IN"]}>
      <CodeBoxes length={4} value={value} onChange={setValue} onComplete={onComplete} error={false} autoFocus={false} />
    </I18nProvider>
  );
}

function boxes() {
  return screen.getAllByLabelText(/^Digit \d of 4$/);
}

describe("CodeBoxes", () => {
  it("draws exactly the server's number of boxes", async () => {
    await render(<Harness onComplete={jest.fn()} />);

    expect(boxes()).toHaveLength(4);
  });

  it("sends the code on the last digit, one box at a time", async () => {
    const onComplete = jest.fn();
    await render(<Harness onComplete={onComplete} />);

    for (const [index, digit] of "4719".split("").entries()) {
      await fireEvent.changeText(boxes()[index]!, digit);
    }

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("4719");
  });

  it("fills every box from the phone's code auto-fill, whichever box got it", async () => {
    const onComplete = jest.fn();
    await render(<Harness onComplete={onComplete} />);

    await fireEvent.changeText(boxes()[2]!, "8261");

    expect(onComplete).toHaveBeenCalledWith("8261");
  });

  it("lets any digit be changed, and Backspace on an empty box clears the one before", async () => {
    const onComplete = jest.fn();
    await render(<Harness onComplete={onComplete} />);
    await fireEvent.changeText(boxes()[0]!, "1");
    await fireEvent.changeText(boxes()[1]!, "2");

    await fireEvent(boxes()[2]!, "keyPress", { nativeEvent: { key: "Backspace" } });
    await fireEvent.changeText(boxes()[1]!, "5");
    await fireEvent.changeText(boxes()[2]!, "6");
    await fireEvent.changeText(boxes()[3]!, "7");

    expect(onComplete).toHaveBeenCalledWith("1567");
  });
});

describe("typedText", () => {
  it("keeps only the new digit when the box briefly holds two", () => {
    expect(typedText("3", "38")).toBe("8");
    expect(typedText("3", "83")).toBe("8");
    expect(typedText("", "5")).toBe("5");
    expect(typedText("3", "1234")).toBe("1234");
  });
});

describe("wrongCodeMessage", () => {
  const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key);

  it("says how many tries are left, and to ask for a new code at none", () => {
    expect(wrongCodeMessage(t as never, 3)).toBe('work.jobCode.wrong:{"count":3}');
    expect(wrongCodeMessage(t as never, 1)).toBe("work.jobCode.wrongOne");
    expect(wrongCodeMessage(t as never, 0)).toBe("work.jobCode.spent");
    expect(wrongCodeMessage(t as never, null)).toBe("work.jobCode.wrongNoCount");
  });
});
