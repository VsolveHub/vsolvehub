import type { StayProperty } from "../model";

/** A stay as the server returns it, for tests of the enquiry and visit panels. */
export function mockProperty(overrides: Partial<StayProperty> = {}): StayProperty {
  return {
    id: "prop-1",
    slug: "demo-pg",
    title: "Green Villa PG",
    variant: "variant-1",
    description: "Cozy rooms with all amenities.",
    host_id: "host-1",
    partner_id: "partner-1",
    host_name: "Ramesh Rao",
    host_phone: "+919876500003",
    location_text: "Gachibowli, Hyderabad",
    min_stay_nights: 1,
    booking_mode: "ENQUIRY",
    booking_enabled: false,
    starting_price: null,
    custom_amenities: [],
    visit_slots: [],
    price_period: "MONTH",
    room_style: "SHARED",
    amenities: [],
    highlights: [],
    can_review: false,
    visits_offered: false,
    area_latitude: null,
    area_longitude: null,
    public_state: "PUBLISHED",
    media: [],
    reviews: [],
    created_at: "2026-08-01T10:00:00Z",
    structured_fields: {},
    units: [
      {
        id: "unit-1",
        name: "Double sharing",
        sharing_count: 2,
        max_guests: 2,
        nightly_rate_paise: 900_000,
        prices: [{ period: overrides.price_period === "NIGHT" ? "NIGHT" : "MONTH", amount_paise: 900_000 }],
        price_basis: "PER_BED",
        deposit_paise: null,
        custom_features: [],
        is_active: true,
        media: [],
        looks: [],
      },
    ],
    ...overrides,
  } as unknown as StayProperty;
}

/** What the API client throws for a refused request: a code and an HTTP status. */
export function refusal(code: string, status = 400, message = "Refusal message") {
  return Object.assign(new Error(message), { code, status });
}
