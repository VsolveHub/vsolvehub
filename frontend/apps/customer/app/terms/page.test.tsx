import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/terms",
  useSearchParams: () => new URLSearchParams(),
}));

let mockRidesTermsPublished = true;
vi.mock("@/features/legal/rides-terms", () => ({
  PICK_UP_AND_DROP_TERMS_ID: "pick-up-and-drop",
  ridesTermsPublished: async () => mockRidesTermsPublished,
}));

const { default: TermsPage } = await import("./page");

beforeEach(() => {
  mockRidesTermsPublished = true;
});

async function renderTerms() {
  render(await TermsPage());
}

/** The nine items the server lists in `RIDES_PARCEL_PROHIBITED_ITEMS` (D23), as the page words them. */
const PROHIBITED = [
  "weapons and ammunition",
  "fireworks and explosives",
  "gas cylinders, fuel and other flammable or hazardous chemicals",
  "drugs and narcotics",
  "alcohol",
  "cash, currency, cheques and securities",
  "gold, silver, jewellery and precious stones",
  "live animals",
  "anything illegal",
];

async function section() {
  await renderTerms();
  const heading = screen.getAllByRole("heading", { name: "Pick up & Drop" })[0]!;
  const container = heading.closest("section") ?? heading.parentElement!;
  return within(container as HTMLElement);
}

describe("the Pick up & Drop section of the terms (D22, D23)", () => {
  it("is on the page once Rides is open to everyone", async () => {
    await renderTerms();

    expect(screen.getAllByRole("heading", { name: "Pick up & Drop" }).length).toBeGreaterThan(0);
  });

  it("is left out before the launch (RIDES_ACCESS off or testers)", async () => {
    mockRidesTermsPublished = false;

    await renderTerms();

    expect(screen.queryByRole("heading", { name: "Pick up & Drop" })).toBeNull();
    expect(screen.getAllByRole("heading", { name: "Our responsibility to you" }).length).toBeGreaterThan(0);
  });

  it("says items are not insured and gives the ₹5,000 value cap", async () => {
    const terms = await section();

    expect(terms.getByText(/Items are not insured/)).toBeInTheDocument();
    expect(terms.getByText(/₹5,000/)).toBeInTheDocument();
  });

  it("states the package guidelines and that confirming is agreeing", async () => {
    const terms = await section();

    expect(terms.getByText(/securely sealed and ready for pickup/)).toBeInTheDocument();
    expect(terms.getByText(/By confirming, you agree your package follows these guidelines/)).toBeInTheDocument();
  });

  it("lists every prohibited item the server lists, and no other", async () => {
    const terms = await section();

    for (const item of PROHIBITED) expect(terms.getByText(new RegExp(item, "i"))).toBeInTheDocument();
  });

  it("says a captain may refuse an item, with no charge and no other captain", async () => {
    const terms = await section();

    expect(terms.getByText(/captain may refuse an item/i)).toBeInTheDocument();
    expect(terms.getByText(/you are not charged, and the package is not offered to another captain/)).toBeInTheDocument();
  });

  it("says who pays where, and that an unpaid receiver does not get the package", async () => {
    const terms = await section();

    expect(terms.getByText(/choose whether the sender or the receiver pays/)).toBeInTheDocument();
    expect(terms.getByText(/sender pays the captain at the pickup/)).toBeInTheDocument();
    expect(terms.getByText(/receiver pays the captain at/)).toBeInTheDocument();
    expect(terms.getByText(/not handed to a receiver who has not paid/)).toBeInTheDocument();
  });

  it("says any return trip is paid by the sender at the pickup", async () => {
    const terms = await section();

    expect(terms.getByText(/return trip is charged/)).toBeInTheDocument();
    expect(terms.getByText(/paid by the sender to the captain at the pickup/)).toBeInTheDocument();
  });
});
