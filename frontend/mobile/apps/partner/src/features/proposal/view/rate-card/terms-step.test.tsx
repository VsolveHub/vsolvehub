import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { EMPTY_COMMERCIAL_ESTIMATE, type CommercialEstimateDraft } from "../../model/commercial-estimate-draft";
import { TermsStep, isCustomCompletion, validUntilFor, validityDaysOf } from "./terms-step";

// Only the keys these tests read, with the website's English.
const catalog = {
  "proposal.ratecard.custom": "Custom",
  "proposal.ratecard.terms.oneWeek": "1 week",
  "proposal.ratecard.terms.chargeTransport": "Transport",
  "proposal.ratecard.terms.workingDaysToComplete": "Working days to complete",
  "proposal.ratecard.terms.validityDays": { one: "{count} day", other: "{count} days" },
  "proposal.ratecard.terms.customise": "Customise",
  "proposal.ratecard.terms.removePart": "Remove part {n}",
  "proposal.ratecard.terms.addPart": "Add a part",
} as never;

// Agent A's shared pieces, reduced to plain pressables so this test is about the step only.
jest.mock("./parts", () => {
  const { Pressable: P, Text: T, View: V } = require("react-native");
  return {
    TermGroup: ({ title, children }: { title: string; children: unknown }) => (
      <V>
        <T>{title}</T>
        {children}
      </V>
    ),
    Chip: ({ onClick, children }: { onClick: () => void; children: unknown }) => (
      <P accessibilityRole="button" onPress={onClick}>
        <T>{children}</T>
      </P>
    ),
    Tile: ({ onClick, children }: { onClick: () => void; children: unknown }) => (
      <P accessibilityRole="radio" onPress={onClick}>
        <T>{children}</T>
      </P>
    ),
  };
});

function draftWith(patch: Partial<CommercialEstimateDraft> = {}): CommercialEstimateDraft {
  return { ...EMPTY_COMMERCIAL_ESTIMATE, ...patch };
}

async function show(draft: CommercialEstimateDraft, onChange = jest.fn(), onCharge = jest.fn()) {
  const view = await render(
    <I18nProvider locale="en-IN" catalog={catalog}>
      <TermsStep draft={draft} onChange={onChange} onCharge={onCharge} newId={(kind) => `${kind}-1`} />
    </I18nProvider>,
  );
  return { view, onChange, onCharge };
}

/** Runs the updater the step passed to onChange against a draft. */
function apply(onChange: jest.Mock, draft: CommercialEstimateDraft): CommercialEstimateDraft {
  const change = onChange.mock.calls.at(-1)?.[0] as (d: CommercialEstimateDraft) => CommercialEstimateDraft;
  return change(draft);
}

describe("terms helpers", () => {
  it("treats only non-preset day counts as custom", () => {
    expect(isCustomCompletion(7)).toBe(false);
    expect(isCustomCompletion(10)).toBe(true);
    expect(isCustomCompletion(null)).toBe(false);
    expect(isCustomCompletion(undefined)).toBe(false);
  });

  it("round-trips a validity choice", () => {
    expect(validityDaysOf(validUntilFor(15))).toBe(15);
    expect(validityDaysOf(null)).toBeNull();
    expect(validityDaysOf("not a date")).toBeNull();
  });
});

describe("TermsStep", () => {
  it("picking a duration tile sets completionDays", async () => {
    const { view, onChange } = await show(draftWith());
    await fireEvent.press(view.getByText("1 week"));
    expect(apply(onChange, draftWith()).completionDays).toBe(7);
  });

  it("Custom opens a blank field and typing sets the days", async () => {
    const { view, onChange } = await show(draftWith({ completionDays: 7 }));
    await fireEvent.press(view.getByText("Custom"));
    expect(apply(onChange, draftWith({ completionDays: 7 })).completionDays).toBeNull();
    const input = view.getByLabelText("Working days to complete");
    await fireEvent.changeText(input, "12");
    expect(apply(onChange, draftWith()).completionDays).toBe(12);
  });

  it("ignores non-digit input in the custom days field", async () => {
    const { view, onChange } = await show(draftWith({ completionDays: 10 }));
    onChange.mockClear();
    await fireEvent.changeText(view.getByLabelText("Working days to complete"), "1a");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("picking a validity tile sets validUntil about that many days ahead", async () => {
    const { view, onChange } = await show(draftWith());
    await fireEvent.press(view.getByText("7 days"));
    expect(validityDaysOf(apply(onChange, draftWith()).validUntil)).toBe(7);
  });

  it("Customise switches the payment template to CUSTOM", async () => {
    const { view, onChange } = await show(draftWith({ paymentTemplate: "HALF" }));
    await fireEvent.press(view.getByText("Customise"));
    expect(apply(onChange, draftWith()).paymentTemplate).toBe("CUSTOM");
  });

  it("custom payment: adds a part with a new id and keeps at least one part", async () => {
    const one = draftWith({
      paymentTemplate: "CUSTOM",
      installments: [{ id: "i1", title: "", deliverable: "", amountPaise: null, endsOn: null }],
    });
    const { view, onChange } = await show(one);
    await fireEvent.press(view.getByLabelText("Add a part"));
    expect(apply(onChange, one).installments.map((row) => row.id)).toEqual(["i1", "installment-1"]);
    expect(view.getByLabelText("Remove part 1").props.accessibilityState.disabled).toBe(true);
  });

  it("an extra-charge chip hands the code to the shell", async () => {
    const { view, onCharge } = await show(draftWith());
    await fireEvent.press(view.getByText("Transport"));
    expect(onCharge).toHaveBeenCalledWith("TRANSPORT");
  });
});
