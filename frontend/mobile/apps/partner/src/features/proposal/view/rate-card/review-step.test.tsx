import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { EMPTY_COMMERCIAL_ESTIMATE, type CommercialEstimateDraft } from "../../model/commercial-estimate-draft";
import type { ProposalFinancialSummary } from "../../queries";
import { ReviewStep } from "./review-step";

jest.mock("./parts", () => ({
  chargeLabel: (_code: string, label: string) => label,
}));

const catalog = {
  "proposal.ratecard.review.checking": "Checking tax, fees and totals with Vsolve…",
  "proposal.ratecard.review.fixOnWorkStep": "Fix on the work step",
} as never;

const draft: CommercialEstimateDraft = {
  ...EMPTY_COMMERCIAL_ESTIMATE,
  mode: "ITEM_WISE",
  itemLines: [
    { id: "l1", title: "Fan point", quantity: 2, ratePaise: 50_000 } as unknown as CommercialEstimateDraft["itemLines"][number],
  ],
};

const preview = {
  line_subtotal_paise: 100_000,
  authorized_charges_paise: 0,
  partner_service_tax_paise: 18_000,
  customer_total_paise: 118_000,
  partner_net_paise: 95_000,
} as ProposalFinancialSummary;

type Props = Partial<React.ComponentProps<typeof ReviewStep>>;

async function show(props: Props = {}) {
  const onFix = jest.fn();
  const view = await render(
    <I18nProvider locale="en-IN" catalog={catalog}>
      <ReviewStep
        draft={draft}
        preview={preview}
        isChecking={false}
        previewError={null}
        blocked={false}
        errors={{}}
        lineErrors={null}
        materialCount={3}
        partnerTurnkey={false}
        onFix={onFix}
        {...props}
      />
    </I18nProvider>,
  );
  return { view, onFix };
}

describe("ReviewStep", () => {
  it("lists the lines and shows the server totals", async () => {
    const { view } = await show();
    expect(view.getByText("Fan point")).toBeTruthy();
    expect(view.getAllByText(/1,180/).length).toBeGreaterThan(0);
  });

  it("says it is checking while there is no current preview", async () => {
    const { view } = await show({ preview: undefined, isChecking: true });
    expect(view.getByText("Checking tax, fees and totals with Vsolve…")).toBeTruthy();
  });

  it("shows the refusal beside its line and a fix button that goes to step 2", async () => {
    const { view, onFix } = await show({ lineErrors: { message: "Rate is outside the band", itemLineIds: ["l1"] } as never });
    expect(view.getByText("Rate is outside the band")).toBeTruthy();
    await fireEvent.press(view.getByText("Fix on the work step"));
    expect(onFix).toHaveBeenCalledWith(2);
  });

  it("shows the first blocking error when blocked and nothing to preview", async () => {
    const { view } = await show({ preview: undefined, blocked: true, errors: { a: "Add a rate" } });
    expect(view.getByText("Add a rate")).toBeTruthy();
  });
});
