import { fireEvent, render } from "@testing-library/react-native";

import { readCustomerVisitSlotGrid } from "../../model/customer-visit-slots";
import { CustomerVisitSlotChooser } from "./customer-visit-slot-chooser";
import { VisitPlanChooser } from "./visit-plan-chooser";

const tiers = [
  { planSize: 1, priceLabel: "₹49", pricePaise: 4900, headline: "One professional visits" },
  { planSize: 2, priceLabel: "₹99", pricePaise: 9900, headline: "Two professionals visit" },
];

describe("VisitPlanChooser", () => {
  it("shows each size with the server's price and reports the choice", async () => {
    const onChange = jest.fn();
    const view = await render(<VisitPlanChooser tiers={tiers} value={2} onChange={onChange} />);

    expect(view.getByText("₹49")).toBeTruthy();
    expect(view.getByText("₹99")).toBeTruthy();
    expect(view.getByText("2 professionals selected")).toBeTruthy();
    expect(view.queryByText("Free visits")).toBeNull();

    await fireEvent.press(view.getByText("1 professional"));
    expect(onChange).toHaveBeenCalledWith(1);
  });

  it("says plainly when no visit plan is priced, instead of inventing one", async () => {
    const view = await render(<VisitPlanChooser tiers={[]} value={null} onChange={jest.fn()} />);
    expect(view.getByText("We cannot offer site visits here yet")).toBeTruthy();
  });
});

describe("CustomerVisitSlotChooser", () => {
  const grid = readCustomerVisitSlotGrid({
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
  });

  it("asks for one time per professional", async () => {
    const view = await render(
      <CustomerVisitSlotChooser
        planSize={2}
        grid={grid}
        selectedStarts={[null, null]}
        onChange={jest.fn()}
        isLoading={false}
        error={null}
        onRetry={jest.fn()}
      />,
    );
    expect(view.getByText("Visit 1")).toBeTruthy();
    expect(view.getByText("Visit 2")).toBeTruthy();
    expect(view.getByText("0 of 2 visit times chosen")).toBeTruthy();
  });

  it("says so when no time is open, rather than offering made-up ones", async () => {
    const closed = { ...grid, openCount: 0 };
    const view = await render(
      <CustomerVisitSlotChooser
        planSize={1}
        grid={closed}
        selectedStarts={[null]}
        onChange={jest.fn()}
        isLoading={false}
        error={null}
        onRetry={jest.fn()}
      />,
    );
    expect(view.getByText("No visit times are open right now")).toBeTruthy();
  });
});
