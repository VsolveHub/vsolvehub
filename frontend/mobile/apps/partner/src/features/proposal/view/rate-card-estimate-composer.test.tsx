import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import {
  EMPTY_COMMERCIAL_ESTIMATE,
  type CommercialEstimateDraft,
} from "../model/commercial-estimate-draft";
import { RateCardEstimateComposer } from "./rate-card-estimate-composer";

let mockPreview: {
  data: unknown;
  isPlaceholderData: boolean;
  isFetching: boolean;
  error: unknown;
} = { data: undefined, isPlaceholderData: false, isFetching: false, error: null };
let mockSaved: CommercialEstimateDraft | null = null;
const mockSave = jest.fn(() => Promise.resolve());

jest.mock("../model/commercial-estimate-draft", () => ({
  ...jest.requireActual("../model/commercial-estimate-draft"),
  loadCommercialEstimate: () => Promise.resolve(mockSaved),
  saveCommercialEstimate: (...args: unknown[]) => (mockSave as (...a: unknown[]) => unknown)(...args),
}));
jest.mock("../queries", () => ({
  useProposalFinancialPreview: () => mockPreview,
  isCustomTitleScreened: () => false,
  isRateCardUnavailable: () => false,
  isRateOutsideBand: () => false,
  refusedLineOf: () => ({ workItemId: null, index: null, title: null }),
}));
jest.mock("@/features/price-book/queries", () => ({
  usePriceBook: () => ({ data: { items: [] }, isPending: false, isError: false, error: null, refetch: jest.fn() }),
}));
// The steps have their own tests; here each is a stub that names itself.
jest.mock("./rate-card/mode-step", () => {
  const { Text } = require("react-native");
  return { ModeStep: () => <Text>step-mode</Text> };
});
jest.mock("./rate-card/items-step", () => {
  const { Text } = require("react-native");
  return { ItemsStep: () => <Text>step-items</Text>, CustomItemSheet: () => null };
});
jest.mock("./rate-card/labour-step", () => {
  const { Text } = require("react-native");
  return { LabourStep: () => <Text>step-labour</Text>, CustomLabourSheet: () => null };
});
jest.mock("./rate-card/materials-step", () => {
  const { Text } = require("react-native");
  return { MaterialsStep: () => <Text>step-materials</Text>, MaterialSheet: () => null };
});
jest.mock("./rate-card/terms-step", () => {
  const { Text } = require("react-native");
  return { TermsStep: () => <Text>step-terms</Text> };
});
jest.mock("./rate-card/review-step", () => {
  const { Text } = require("react-native");
  return { ReviewStep: () => <Text>step-review</Text> };
});

const catalog = {
  "proposal.ratecard.sendEstimate": "Send estimate",
  "proposal.ratecard.previewAsCustomer": "Preview as customer",
  "proposal.ratecard.blocked.mode": "Choose how you price",
  "proposal.ratecard.blocked.lines": "Add at least one line",
  "proposal.ratecard.previousStep": "Previous estimate step",
  "common.continue": "Continue",
};

/** A complete item-wise draft: every step can be left and the body can be previewed. */
const COMPLETE: CommercialEstimateDraft = {
  ...EMPTY_COMMERCIAL_ESTIMATE,
  mode: "ITEM_WISE",
  itemLines: [
    {
      id: "custom-1",
      category: "",
      title: "Fan point",
      unit: "each",
      quantity: "2",
      ratePaise: 50_000,
      workItemId: null,
      isCustom: true,
    },
  ],
  warrantyTerms: "One year",
  completionDays: 3,
  validUntil: "2026-12-31T00:00:00Z",
};

async function open(onSend = jest.fn(), draft: CommercialEstimateDraft | null = COMPLETE) {
  mockSaved = draft;
  const view = await render(
    <I18nProvider locale="en-IN" catalog={catalog}>
      <RateCardEstimateComposer
        invitationId="inv-1"
        siteVisitId="visit-1"
        serviceName="Wiring"
        brief={[]}
        pricingSkillCode="electrician"
        materialFulfilmentMode="CUSTOMER_PROCURES"
        visitCompleted
        initialDraft={null}
        isSubmitting={false}
        submitError={null}
        onSend={onSend}
      />
    </I18nProvider>,
  );
  return { view, onSend };
}

async function toReview(view: Awaited<ReturnType<typeof render>>) {
  await waitFor(() => expect(view.getByText("step-items")).toBeTruthy());
  await fireEvent.press(view.getByText("Continue"));
  await fireEvent.press(view.getByText("Continue"));
  await fireEvent.press(view.getByText("Continue"));
  expect(view.getByText("step-review")).toBeTruthy();
}

const PRICED = {
  customer_total_paise: 100_000,
  stages: [],
  suggested_material_list: [],
  suggested_included_supply_list: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPreview = { data: undefined, isPlaceholderData: false, isFetching: false, error: null };
});

describe("RateCardEstimateComposer", () => {
  it("opens on the mode step when nothing was saved", async () => {
    const { view } = await open(jest.fn(), null);
    await waitFor(() => expect(view.getByText("step-mode")).toBeTruthy());
    expect(view.getByText("Choose how you price")).toBeTruthy();
  });

  it("goes back one estimate step without leaving the draft", async () => {
    const { view } = await open();
    await waitFor(() => expect(view.getByText("step-items")).toBeTruthy());
    await fireEvent.press(view.getByRole("button", { name: "Previous estimate step" }));
    expect(view.getByText("step-mode")).toBeTruthy();
    expect(view.queryByText("step-items")).toBeNull();
  });

  it("restores the saved draft onto the work step", async () => {
    const { view } = await open();
    await waitFor(() => expect(view.getByText("step-items")).toBeTruthy());
  });

  it("keeps Send disabled until the server has priced exactly this body", async () => {
    const { view, onSend } = await open();
    await toReview(view);
    const send = () => view.getByRole("button", { name: "Send estimate" });
    expect(send()).toBeDisabled();
    await fireEvent.press(send());
    expect(onSend).not.toHaveBeenCalled();

  });

  it("does not take a placeholder (the previous draft's answer) for a price of this body", async () => {
    mockPreview = { data: PRICED, isPlaceholderData: true, isFetching: false, error: null };
    const { view, onSend } = await open();
    await toReview(view);
    // Past the 450 ms debounce, so the only thing still wrong is the placeholder.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(view.getByRole("button", { name: "Send estimate" })).toBeDisabled();
    await fireEvent.press(view.getByRole("button", { name: "Send estimate" }));
    expect(onSend).not.toHaveBeenCalled();
  });

  it("sends the body the preview priced, once the preview matches", async () => {
    mockPreview = { data: PRICED, isPlaceholderData: false, isFetching: false, error: null };
    const { view, onSend } = await open();
    await toReview(view);
    await waitFor(() => expect(view.getByRole("button", { name: "Send estimate" })).toBeEnabled());
    await fireEvent.press(view.getByRole("button", { name: "Send estimate" }));
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith(
      expect.objectContaining({
        invitation_id: "inv-1",
        site_visit_id: "visit-1",
        estimate_type: "ITEM_WISE",
      }),
    );
  });

  it("saves the draft only after the saved one has been read", async () => {
    const { view } = await open();
    await waitFor(() => expect(view.getByText("step-items")).toBeTruthy());
    expect(mockSave).toHaveBeenCalledWith("inv-1", expect.objectContaining({ mode: "ITEM_WISE" }));
  });
});
