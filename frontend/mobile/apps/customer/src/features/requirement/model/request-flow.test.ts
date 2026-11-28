import type { Schemas } from "@vsolve/api-client";

import type { RequirementQuestionView } from "../adapters";
import {
  answerLabel,
  defaultAnswers,
  defaultPlanSize,
  offeredDays,
  persistCustomerVisitSlotsForSubmit,
  persistVisitPlanSelectionForSubmit,
  requestVariant,
  requiredAnswered,
  sendButtonLabel,
  sendReassurance,
  serviceQuestionOf,
  toPlaceAndDateSaveInput,
  toggleValue,
} from "./request-flow";

function tier(planSize: number) {
  return { planSize, priceLabel: `₹${planSize}`, pricePaise: planSize * 100, headline: "" };
}

function variant(id: string, archetype: string): Schemas["RequirementVariant"] {
  return { id, name: id, fulfilment_archetype: archetype, questions: [] } as unknown as Schemas["RequirementVariant"];
}

const CHOICE: RequirementQuestionView = {
  code: "furniture_type",
  label: "What are we building?",
  kind: "choice",
  required: true,
  options: [
    { value: "wardrobe", label: "Wardrobe" },
    { value: "tv-unit", label: "TV unit" },
  ],
};

describe("requestVariant", () => {
  it("takes the first workforce or project variant, never simply the first one", () => {
    expect(
      requestVariant([variant("a1", "A1_TASK_VISIT"), variant("a5", "A5_CUSTOM_PROJECT")])?.id,
    ).toBe("a5");
  });

  it("finds nothing when no variant takes requests", () => {
    expect(requestVariant([variant("a1", "A1_TASK_VISIT")])).toBeNull();
  });
});

describe("defaultPlanSize", () => {
  it("starts on two where the server sells two", () => {
    expect(defaultPlanSize([tier(1), tier(2), tier(3)])).toBe(2);
  });

  it("starts on the smallest published size otherwise", () => {
    expect(defaultPlanSize([tier(3), tier(1)])).toBe(1);
  });

  it("starts on nothing when nothing is published", () => {
    expect(defaultPlanSize([])).toBeNull();
  });
});

describe("toPlaceAndDateSaveInput", () => {
  it("is not ready until both the address and the date are chosen", () => {
    expect(
      toPlaceAndDateSaveInput({
        requirementId: "req-1",
        addressId: null,
        requestedStart: "2026-11-29",
        flexibilityDays: 0,
        serviceBy: null,
      }),
    ).toBeNull();
    expect(
      toPlaceAndDateSaveInput({
        requirementId: "req-1",
        addressId: "addr-1",
        requestedStart: null,
        flexibilityDays: 0,
        serviceBy: null,
      }),
    ).toBeNull();
  });

  it("sends the start as local midnight", () => {
    const input = toPlaceAndDateSaveInput({
      requirementId: "req-1",
      addressId: "addr-1",
      requestedStart: "2026-11-29",
      flexibilityDays: 7,
      serviceBy: null,
    });
    expect(input).toMatchObject({ requirementId: "req-1", addressId: "addr-1", flexibilityDays: 7 });
    expect(input?.requestedStart).toBe(new Date(2026, 10, 29, 0, 0, 0, 0).toISOString());
  });
});

describe("persistVisitPlanSelectionForSubmit", () => {
  it("saves the size on screen when it differs from the saved one", async () => {
    const choose = jest.fn().mockResolvedValue({});
    await persistVisitPlanSelectionForSubmit({
      isA5: true,
      requirementId: "req-1",
      selectedPlanSize: 2,
      savedPlanSize: 3,
      choose,
    });
    expect(choose).toHaveBeenCalledWith({ requirementId: "req-1", planSize: 2 });
  });

  it("writes nothing for a workforce request or an unchanged size", async () => {
    const choose = jest.fn();
    await persistVisitPlanSelectionForSubmit({
      isA5: false,
      requirementId: "req-1",
      selectedPlanSize: 2,
      savedPlanSize: null,
      choose,
    });
    await persistVisitPlanSelectionForSubmit({
      isA5: true,
      requirementId: "req-1",
      selectedPlanSize: 2,
      savedPlanSize: 2,
      choose,
    });
    expect(choose).not.toHaveBeenCalled();
  });
});

describe("persistCustomerVisitSlotsForSubmit", () => {
  const grid: Schemas["VisitSlotGrid"] = {
    server_now: "2026-11-28T04:00:00Z",
    visit_duration_minutes: 60,
    turnaround_minutes: 30,
    availability_is_preliminary: false,
    timezone: "Asia/Kolkata",
    days: [
      {
        date: "2026-11-29",
        is_today: false,
        slots: [
          {
            id: "signed-a",
            starts_at: "2026-11-29T04:30:00Z",
            ends_at: "2026-11-29T05:30:00Z",
            is_available: true,
            unavailable_reason: null,
          },
        ],
      },
    ],
  };

  it("redeems the refreshed grid's token for each chosen time", async () => {
    const choose = jest.fn().mockResolvedValue({});
    await persistCustomerVisitSlotsForSubmit({
      requirementId: "req-1",
      planSize: 1,
      selectedStarts: ["2026-11-29T04:30:00Z"],
      refreshGrid: async () => grid,
      choose,
    });
    expect(choose).toHaveBeenCalledWith(
      expect.objectContaining({ requirementId: "req-1", slotIds: ["signed-a"] }),
    );
  });

  it("refuses a time that is no longer in the grid instead of sending without it", async () => {
    const choose = jest.fn();
    await expect(
      persistCustomerVisitSlotsForSubmit({
        requirementId: "req-1",
        planSize: 1,
        selectedStarts: ["2026-11-30T04:30:00Z"],
        refreshGrid: async () => grid,
        choose,
      }),
    ).rejects.toThrow("One or more selected visit times are no longer available.");
    expect(choose).not.toHaveBeenCalled();
  });
});

describe("the send step's words", () => {
  it("names the server's price, and never calls a priced visit free", () => {
    expect(sendReassurance("₹99")).toBe("Free to send. ₹99 only when a pro confirms a time.");
    expect(sendReassurance(null)).toBe("Free to send. Nothing is booked yet.");
  });

  it("says what is still missing on the button", () => {
    expect(sendButtonLabel({ needsVisitPlan: true, needsVisitTimes: false })).toBe(
      "Select number of estimates",
    );
    expect(sendButtonLabel({ needsVisitPlan: false, needsVisitTimes: true })).toBe(
      "Choose visit times",
    );
    expect(sendButtonLabel({ needsVisitPlan: false, needsVisitTimes: false })).toBe(
      "Send a request",
    );
  });
});

describe("answers", () => {
  it("requires every required question to be answered", () => {
    expect(requiredAnswered([CHOICE], {})).toBe(false);
    expect(requiredAnswered([CHOICE], { furniture_type: "wardrobe" })).toBe(true);
    expect(requiredAnswered([], {})).toBe(true);
  });

  it("applies the catalogue's published defaults", () => {
    expect(
      defaultAnswers([{ ...CHOICE, code: "shoes", kind: "boolean", defaultValue: true }, CHOICE]),
    ).toEqual({ shoes: true });
  });

  it("treats a brief that is one choice as the service picker", () => {
    expect(serviceQuestionOf([CHOICE])?.code).toBe("furniture_type");
    expect(serviceQuestionOf([CHOICE, { ...CHOICE, code: "other" }])).toBeNull();
  });

  it("shows answers as the words tapped, not the codes", () => {
    expect(answerLabel(CHOICE, "tv-unit")).toBe("TV unit");
    expect(answerLabel({ ...CHOICE, kind: "multi" }, ["wardrobe", "tv-unit"])).toBe(
      "Wardrobe + TV unit",
    );
    expect(answerLabel({ ...CHOICE, kind: "boolean" }, false)).toBe("No");
    expect(answerLabel(CHOICE, "")).toBeNull();
  });

  it("toggles one code in a multi-select answer", () => {
    expect(toggleValue(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleValue(["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("offeredDays", () => {
  const now = new Date(2026, 10, 28, 15, 0, 0);

  it("offers ten days from today for a job or a visit", () => {
    const days = offeredDays({ eventMode: false }, now);
    expect(days).toHaveLength(10);
    expect(days[0]).toMatchObject({ iso: "2026-11-28", offset: 0 });
  });

  it("starts an event tomorrow and runs further ahead", () => {
    const days = offeredDays({ eventMode: true }, now);
    expect(days).toHaveLength(180);
    expect(days[0]).toMatchObject({ iso: "2026-11-29", offset: 1 });
  });
});
