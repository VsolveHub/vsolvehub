import { render, screen } from "@testing-library/react-native";

import { DayRatesScreen } from "./day-rates-screen";

const mockRates = jest.fn();
jest.mock("../queries", () => ({ usePartnerDayRates: () => mockRates() }));

const rate = (overrides: Record<string, unknown> = {}) => ({
  capability_id: "cap-1",
  trade_name: "Mason",
  service_area_id: "area-1",
  service_area_name: "Hyderabad 500032",
  lead_day_receipt_paise: 90000,
  overtime_hourly_paise: 12000,
  standard_day_hours: 8,
  inclusions: ["Own tools"],
  effective_from: "2026-01-01",
  ...overrides,
});

describe("DayRatesScreen", () => {
  it("shows the lead's per-person day rate, overtime, day length and inclusions, grouped by trade", async () => {
    mockRates.mockReturnValue({
      isSuccess: true,
      isPending: false,
      error: null,
      data: { rates: [rate(), rate({ capability_id: "cap-2", trade_name: "Painter", service_area_name: "Gachibowli", inclusions: [] })] },
      refetch: jest.fn(),
    });
    await render(<DayRatesScreen />);
    expect(screen.getByText("Mason")).toBeTruthy();
    expect(screen.getByText("Painter")).toBeTruthy();
    expect(screen.getByText("Hyderabad 500032")).toBeTruthy();
    expect(screen.getAllByText(/₹900.* per person per day/)).toHaveLength(2);
    expect(screen.getAllByText(/8-hour day/)).toHaveLength(2);
    expect(screen.getByText("• Own tools")).toBeTruthy();
  });

  it("says plainly when there are no day rates yet", async () => {
    mockRates.mockReturnValue({ isSuccess: true, isPending: false, error: null, data: { rates: [] }, refetch: jest.fn() });
    await render(<DayRatesScreen />);
    expect(screen.getByText("No day rates yet")).toBeTruthy();
  });
});
