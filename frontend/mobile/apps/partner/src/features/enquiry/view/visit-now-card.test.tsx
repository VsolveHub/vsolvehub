import { render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";

import { catalogs } from "../../../i18n/catalogs";
import { VisitProgress } from "./visit-now-card";

// Draw each pictogram as its name, so the test can see which icon a step shows.
jest.mock("../../work-stack/view/pictogram", () => {
  const { Text } = jest.requireActual("react-native");
  return { Pictogram: ({ name }: { name: string }) => <Text>{`icon:${name}`}</Text> };
});

const show = (status: Parameters<typeof VisitProgress>[0]["status"]) =>
  render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <VisitProgress status={status} />
    </I18nProvider>,
  );

describe("VisitProgress", () => {
  it.each(["CANCELLED", "VENDOR_NO_SHOW", "CUSTOMER_NO_SHOW"] as const)("shows no steps when the visit is %s", async (status) => {
    const view = await show(status);
    expect(view.queryByText("Visit")).toBeNull();
    expect(view.queryByText("On site")).toBeNull();
    expect(view.queryByText("Estimate")).toBeNull();
  });

  it("shows the three steps with nothing ticked before the visit", async () => {
    const view = await show("SCHEDULED");
    expect(view.getByText("Visit")).toBeTruthy();
    expect(view.getByText("On site")).toBeTruthy();
    expect(view.getByText("Estimate")).toBeTruthy();
    expect(view.queryByText("icon:done")).toBeNull();
  });

  it("ticks the visit step once the partner is on site", async () => {
    const view = await show("IN_PROGRESS");
    expect(view.getAllByText("icon:done")).toHaveLength(1);
    expect(view.queryByText("icon:date")).toBeNull();
    expect(view.getByText("icon:site")).toBeTruthy();
  });

  it("ticks the visit and on-site steps once the visit is completed", async () => {
    const view = await show("COMPLETED");
    expect(view.getAllByText("icon:done")).toHaveLength(2);
    expect(view.getByText("icon:price")).toBeTruthy();
  });
});
