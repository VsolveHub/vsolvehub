import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";
import { router } from "expo-router";

import type { EnquiryRecord } from "@/features/enquiry/model/wire";
import type { SiteVisit } from "@/features/visit/model/visit-state";

import { CommercialEstimateFlow } from "./commercial-estimate-flow";

const mockMutate = jest.fn();
const mockReset = jest.fn();
let mockSubmitError: { code: string } | null = null;
const mockClear = jest.fn();

jest.mock("../queries", () => {
  const codeIs = (error: unknown, code: string) =>
    typeof error === "object" && error !== null && (error as { code?: string }).code === code;
  return {
    useSubmitProposal: () => ({
      mutate: mockMutate,
      reset: mockReset,
      isPending: false,
      error: mockSubmitError,
    }),
    isProposalWindowClosed: (error: unknown) => codeIs(error, "m2_proposal_window_closed"),
    isRateOutsideBand: (error: unknown) => codeIs(error, "rate_outside_band"),
    isCustomTitleScreened: (error: unknown) => codeIs(error, "custom_title_screened"),
  };
});
jest.mock("@/features/visit/queries", () => ({
  isVisitNotCompleted: (error: unknown) =>
    typeof error === "object" && error !== null && (error as { code?: string }).code === "m2_visit_not_completed",
}));
jest.mock("@vsolve/query/native", () => ({
  describeError: () => ({ title: "Could not send", message: "Try again.", severity: "error", reference: null }),
}));
jest.mock("./commercial-estimate-composer", () => ({
  clearSavedCommercialEstimate: (...args: unknown[]) => mockClear(...args),
}));
// The composer has its own test; here it only shows what the flow handed it.
jest.mock("./rate-card-estimate-composer", () => {
  const { Pressable, Text, View } = require("react-native");
  return {
    RateCardEstimateComposer: (props: {
      visitCompleted: boolean;
      notice: unknown;
      onSend: (body: unknown) => void;
    }) => (
      <View>
        {props.notice as never}
        <Text>{props.visitCompleted ? "composer-visit-done" : "composer-visit-open"}</Text>
        <Pressable accessibilityRole="button" onPress={() => props.onSend({ invitation_id: "inv-1" })}>
          <Text>stub-send</Text>
        </Pressable>
      </View>
    ),
  };
});

const catalog = {
  "proposal.commercialFlow.noVisitTitle": "No visit yet",
  "proposal.commercialFlow.noVisitBody": "Book the visit first.",
  "proposal.commercialFlow.backToEnquiry": "Back to the enquiry",
  "proposal.commercialFlow.notConfiguredTitle": "Materials not set up",
  "proposal.commercialFlow.notConfiguredMessage": "Ask support.",
  "proposal.commercialFlow.closeVisitTitle": "Close the visit first",
  "proposal.commercialFlow.closeVisitMessage": "The estimate opens after the visit.",
  "proposal.commercialFlow.goToEnquiry": "Go to the enquiry",
  "proposal.commercialFlow.revisingTitle": "Revising estimate {revision}",
  "proposal.commercialFlow.revisingMessage": "This becomes estimate {next}.",
  "proposal.tap.composer.closedTitle": "Estimates are closed",
  "proposal.tap.composer.closedMessage": "The window has closed.",
  "proposal.tap.composer.backToWork": "Back to work",
  "common.tryAgain": "Try again",
};

function enquiry(overrides: Partial<EnquiryRecord> = {}): EnquiryRecord {
  return {
    id: "inv-1",
    requirementId: "req-1",
    serviceName: "Wiring",
    pricingSkillCode: "electrician",
    materialFulfilmentMode: "CUSTOMER_PROCURES",
    brief: [],
    ...overrides,
  } as unknown as EnquiryRecord;
}

function visit(status: string): SiteVisit {
  return { id: "visit-1", status } as unknown as SiteVisit;
}

function show(props: { visit: SiteVisit | null; enquiry?: EnquiryRecord; currentProposal?: unknown }) {
  return render(
    <I18nProvider locale="en-IN" catalog={catalog}>
      <CommercialEstimateFlow
        enquiry={props.enquiry ?? enquiry()}
        visit={props.visit}
        enquiryHref="/work/enquiries/inv-1"
        supersedesRevision={props.currentProposal ? 2 : 0}
        currentProposal={(props.currentProposal ?? null) as never}
        onSubmitted={jest.fn()}
      />
    </I18nProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSubmitError = null;
});

describe("CommercialEstimateFlow guards", () => {
  it("says there is no visit yet and goes back to the enquiry", async () => {
    const view = await show({ visit: null });
    expect(view.getByText("No visit yet")).toBeTruthy();
    expect(view.queryByText("stub-send")).toBeNull();
    await fireEvent.press(view.getByText("Back to the enquiry"));
    expect(router.replace).toHaveBeenCalledWith("/work/enquiries/inv-1");
  });

  it("asks for the visit to be closed when it is still open", async () => {
    const view = await show({ visit: visit("IN_PROGRESS") });
    expect(view.getByText("Close the visit first")).toBeTruthy();
    expect(view.getByText("composer-visit-open")).toBeTruthy();
  });

  it("shows the same notice when the server refuses with visit-not-completed", async () => {
    mockSubmitError = { code: "m2_visit_not_completed" };
    const view = await show({ visit: visit("COMPLETED") });
    expect(view.getByText("Close the visit first")).toBeTruthy();
  });

  it("refuses to open when the material mode is not configured", async () => {
    const view = await show({
      visit: visit("COMPLETED"),
      enquiry: enquiry({ materialFulfilmentMode: null }),
    });
    expect(view.getByText("Materials not set up")).toBeTruthy();
    expect(view.queryByText("stub-send")).toBeNull();
  });

  it("tells the vendor which revision they are replacing", async () => {
    const view = await show({ visit: visit("COMPLETED"), currentProposal: { revision: 2, estimate_type: "ITEM_WISE", item_lines: [], labour_lines: [], material_lines: [], other_charges: [], stages: [], inclusions: [], exclusions: [], warranty_terms: "", scope_summary: "", completion_days: null, valid_until: null, material_list: [], included_supply_list: [] } });
    expect(view.getByText("Revising estimate 2")).toBeTruthy();
    expect(view.getByText("This becomes estimate 3.")).toBeTruthy();
  });

  it("opens the closed dialog when the proposal window is closed", async () => {
    mockSubmitError = { code: "m2_proposal_window_closed" };
    const view = await show({ visit: visit("COMPLETED") });
    expect(view.getByText("Estimates are closed")).toBeTruthy();
    await fireEvent.press(view.getByText("Back to work"));
    expect(router.replace).toHaveBeenCalledWith("/work/all");
  });

  it("keeps a line-level refusal off the banner (the composer shows it beside the line)", async () => {
    mockSubmitError = { code: "rate_outside_band" };
    const view = await show({ visit: visit("COMPLETED") });
    expect(view.queryByText("Could not send")).toBeNull();
  });

  it("shows any other refusal with a retry that resets the submit", async () => {
    mockSubmitError = { code: "something_else" };
    const view = await show({ visit: visit("COMPLETED") });
    expect(view.getByText("Could not send")).toBeTruthy();
    await fireEvent.press(view.getByText("Try again"));
    expect(mockReset).toHaveBeenCalled();
  });
});

describe("CommercialEstimateFlow send", () => {
  it("submits the composer's body over the revision being replaced, then clears the saved draft", async () => {
    mockMutate.mockImplementation((_vars, options) => options.onSuccess({ revision: 1 }));
    const onSubmitted = jest.fn();
    const view = await render(
      <I18nProvider locale="en-IN" catalog={catalog}>
        <CommercialEstimateFlow
          enquiry={enquiry()}
          visit={visit("COMPLETED")}
          enquiryHref="/work/enquiries/inv-1"
          supersedesRevision={2}
          currentProposal={null}
          onSubmitted={onSubmitted}
        />
      </I18nProvider>,
    );
    await fireEvent.press(view.getByText("stub-send"));
    expect(mockMutate).toHaveBeenCalledWith(
      {
        body: { invitation_id: "inv-1" },
        supersedesRevision: 2,
        requirementId: "req-1",
        invitationId: "inv-1",
      },
      expect.any(Object),
    );
    expect(mockClear).toHaveBeenCalledWith("inv-1");
    expect(onSubmitted).toHaveBeenCalledWith({ revision: 1 });
  });
});
