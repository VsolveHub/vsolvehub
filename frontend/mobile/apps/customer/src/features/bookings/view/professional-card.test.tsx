// Ported from frontend/apps/customer/features/bookings/view/professional-card.test.tsx (the skills-line case)
import { render, screen } from "@testing-library/react-native";

import { ProfessionalCard } from "./professional-card";

describe("ProfessionalCard", () => {
  it("shows the headline on its own", async () => {
    await render(<ProfessionalCard professional={{ display_name: "Ravi Kumar", headline: "AC technician", experience_band: "", experience_years: 6 }} />);

    expect(screen.getByText("Ravi Kumar")).toBeTruthy();
    expect(screen.getByText("AC technician")).toBeTruthy();
    expect(screen.getByText("6 years of experience")).toBeTruthy();
  });

  it("leaves the skills line out inside a booking: its first skill is rarely the one booked", async () => {
    await render(
      <ProfessionalCard
        professional={{ display_name: "Rohith", headline: "Access Point Installation +76 more", experience_band: "", experience_years: 1 }}
        embedded
      />,
    );

    expect(screen.getByText("Rohith")).toBeTruthy();
    expect(screen.getByText("1 year of experience")).toBeTruthy();
    expect(screen.queryByText(/Access Point Installation/)).toBeNull();
  });
});

it("shows a band without making up an exact number of years", async () => {
  await render(<ProfessionalCard professional={{ display_name: "Ravi", headline: "", experience_band: "NEW", experience_years: null }} />);
  expect(screen.getByText("Under 1 year of experience")).toBeTruthy();
});
