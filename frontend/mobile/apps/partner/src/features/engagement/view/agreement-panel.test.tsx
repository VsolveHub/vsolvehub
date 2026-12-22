import { render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../i18n/catalogs";
import { PROJECT_WORDING } from "../model/engagement-copy";
import { AgreementPanel } from "./agreement-panel";

const engagement = {
  commercial_mode: "MANAGED_PAYMENT_REQUIRED",
  total_paise: 100000,
  amendment_delta_paise: -20000,
  staged_total_paise: 80000,
  tax_paise: 0,
  tax_basis: "",
  commission_paise: 0,
  commission_treatment: "",
  stages: [{ id: "s1", position: 1, label: "Tiling", amount_paise: 80000, scheduled_on: null }],
} as never;

const show = () =>
  render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <AgreementPanel engagement={engagement} wording={PROJECT_WORDING} />
    </I18nProvider>,
  );

describe("AgreementPanel", () => {
  it("shows the server's three totals without adding them up", async () => {
    const view = await show();
    expect(view.getByText("What you agreed to")).toBeTruthy();
    expect(view.getByText("₹1,000")).toBeTruthy();
    expect(view.getByText("−₹200")).toBeTruthy();
    expect(view.getAllByText("₹800").length).toBeGreaterThan(0);
    expect(view.getByText("Tiling")).toBeTruthy();
  });
});
