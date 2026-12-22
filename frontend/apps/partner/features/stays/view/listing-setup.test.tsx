import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const search = vi.hoisted(() => ({ value: "" }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/stays/properties/property-1/setup",
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(search.value),
}));
vi.mock("@/features/location/view/find-on-map", () => ({ FindOnMap: () => null }));
vi.mock("@/features/stays/queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/stays/queries")>();
  return { ...actual, fetchPartnerStayProperties: vi.fn(), fetchStayTaxonomy: vi.fn() };
});

import { fetchPartnerStayProperties, fetchStayTaxonomy, type StayProperty } from "@/features/stays/queries";
import { withI18n } from "@/i18n/test-utils";

import { ListingSetup } from "./listing-setup";

const property = {
  id: "property-1",
  variant: "apartment",
  title: "Lake View",
  location_text: "Gachibowli, Hyderabad",
  description: "",
  latitude: null,
  longitude: null,
  custom_amenities: [],
  media: [],
  units: [],
  managed_floors: ["Ground floor"],
  visit_slots: [],
  visits_enabled: true,
  moderation_status: "DRAFT",
  listing_status: "ACTIVE",
  structured_fields: { furnishing: "Fully furnished" },
} as unknown as StayProperty;

const taxonomy = [{
  id: "apartments",
  name: "Apartments",
  slug: "apartments",
  services: [{
    id: "apartment-service",
    name: "Apartment",
    slug: "apartment",
    variants: [{
      id: "apartment",
      name: "Apartment",
      code: "APARTMENT",
      property_schema: { properties: { furnishing: { type: "string", enum: ["Fully furnished", "Unfurnished"] } } },
      room_schema: {},
      room_name_suggestions: [],
      booking_mode: "ENQUIRY",
      price_period: "MONTH",
      amenity_options: [],
    }],
  }],
}];

function renderSetup(step: string) {
  search.value = `step=${step}`;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(withI18n(
    <QueryClientProvider client={client}>
      <ListingSetup propertyId="property-1" />
    </QueryClientProvider>,
  ));
  return client;
}

beforeEach(() => {
  router.push.mockClear();
  vi.mocked(fetchPartnerStayProperties).mockResolvedValue([property]);
  vi.mocked(fetchStayTaxonomy).mockResolvedValue(taxonomy);
});

describe("listing setup in the step frame", () => {
  it("has no floors page: an old link to it opens the rooms step, which goes back to photos", async () => {
    const client = renderSetup("floors");
    expect(await screen.findByText("Step 6 of 8")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Which floors have guest rooms?" })).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Back" })[0]!);
    expect(router.push).toHaveBeenCalledWith("/stays/properties/property-1/setup?step=photos", { scroll: true });
    client.clear();
  });

  it("opens the name page with the saved answers, and leaves for Stays home from there", async () => {
    const client = renderSetup("name");
    expect(await screen.findByText("Step 2 of 8")).toBeInTheDocument();
    expect(await screen.findByRole("textbox", { name: /Property name/ })).toHaveValue("Lake View");

    // The type is fixed once saved, so there is no page before this one to go back to.
    fireEvent.click(screen.getAllByRole("button", { name: "Back" })[0]!);
    expect(router.push).toHaveBeenCalledWith("/stays");
    client.clear();
  });

  it("asks to share the number only until the owner has agreed once", async () => {
    const first = renderSetup("review");
    expect(await screen.findByRole("checkbox", { name: /Share my number/ })).not.toBeChecked();
    first.clear();
    cleanup();

    vi.mocked(fetchPartnerStayProperties).mockResolvedValue([{ ...property, contact_consent_at: "2026-12-01T00:00:00Z" }]);
    const later = renderSetup("review");
    expect(await screen.findByRole("checkbox", { name: /I own or manage/ })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Share my number/ })).toBeNull();
    later.clear();
  });
});
