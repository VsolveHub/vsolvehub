import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/stays/new",
  useRouter: () => router,
}));
vi.mock("@/features/location/view/find-on-map", () => ({ FindOnMap: () => null }));
const RULE_QUESTIONS = [
  "Is there a gate closing time (curfew)?",
  "Are visitors allowed?",
  "Is smoking allowed?",
  "Are pets allowed?",
  "Is alcohol allowed?",
  "Is there a security guard?",
];
const group = (name: string | RegExp) => within(screen.getByRole("radiogroup", { name }));
/** Answers every house rule: pets and the guard yes, the rest no. */
function answerHouseRules() {
  for (const question of RULE_QUESTIONS) {
    const yes = question.includes("pets") || question.includes("guard");
    fireEvent.click(group(question).getByRole("radio", { name: yes ? "Yes" : "No" }));
  }
}
const RULE_ANSWERS = {
  curfew: false,
  visitors: false,
  smoking: false,
  pets: true,
  alcohol: false,
  security_guard: true,
};

vi.mock("@/features/stays/queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/stays/queries")>();
  return { ...actual, createPartnerStayProperty: vi.fn(), updatePartnerStayProperty: vi.fn() };
});

import {
  createPartnerStayProperty,
  updatePartnerStayProperty,
  type StayProperty,
  type StayPropertyType,
} from "@/features/stays/queries";
import { withI18n } from "@/i18n/test-utils";

import { PropertyCreateFlow, PropertyDetailsEditor } from "./property-create-form";

const propertyTypes: StayPropertyType[] = [{
  label: "Apartments",
  group: "Apartments",
  variant: {
    id: "apartment",
    name: "Apartment",
    code: "APARTMENT",
    property_schema: {
      required: ["furnishing"],
      properties: {
        parking: { type: "boolean" },
        furnishing: { type: "string", enum: ["Fully furnished", "Semi furnished", "Unfurnished"] },
      },
    },
    room_schema: {},
    room_name_suggestions: [],
    booking_mode: "ENQUIRY",
    price_period: "MONTH",
    amenity_options: [{ key: "wifi", label: "WiFi" }],
  },
}];

function renderWithClient(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const view = render(withI18n(<QueryClientProvider client={client}>{ui}</QueryClientProvider>));
  return { client, view };
}

const continueButton = () => screen.getByRole("button", { name: "Continue" });
/** The bar's Back; the header's Back is the first of the two. */
const dockBack = () => screen.getAllByRole("button", { name: "Back" }).at(-1)!;

beforeEach(() => {
  router.push.mockClear();
  window.history.replaceState(null, "", "/stays/new");
});

describe("adding a property, one page at a time", () => {
  it("has Back on every page, keeps answers going back, and sends them all from the photos page", async () => {
    const create = vi.mocked(createPartnerStayProperty);
    create.mockClear();
    // Keep the mutation pending; this test checks the request, not the server response.
    create.mockImplementation(() => new Promise(() => {}));
    const { client } = renderWithClient(
      <PropertyCreateFlow propertyTypes={propertyTypes} defaultLocation="Hyderabad" exitHref="/stays" />,
    );

    expect(screen.getByText("Step 1 of 8")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What are you listing?" })).toBeInTheDocument();
    // One Back in the header, one in the bottom bar.
    expect(screen.getAllByRole("button", { name: "Back" })).toHaveLength(2);
    expect(continueButton()).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Apartments" }));
    fireEvent.click(continueButton());

    expect(screen.getByText("Step 2 of 8")).toBeInTheDocument();
    expect(window.location.search).toBe("?step=name");
    fireEvent.change(screen.getByRole("textbox", { name: /Property name/ }), { target: { value: "Lake View" } });
    fireEvent.click(continueButton());

    expect(screen.getByRole("heading", { name: "About the place" })).toBeInTheDocument();
    fireEvent.click(group(/Parking/).getByRole("radio", { name: "No" }));
    fireEvent.click(screen.getByRole("radio", { name: "Semi-furnished" }));
    // The house rules must all be answered before moving on.
    fireEvent.click(continueButton());
    expect(screen.getByRole("heading", { name: "About the place" })).toBeInTheDocument();
    expect(screen.getByText(/Is there a gate closing time/, { selector: "[role=alert], p, div" })).toBeTruthy();
    answerHouseRules();
    // A monthly type comes with monthly and long stays ticked; the host takes weekly too, and
    // unticking every stay holds the page.
    const stays = within(screen.getByRole("group", { name: "Which stays do you accept?" }));
    expect(stays.getByRole("button", { name: "Monthly" })).toHaveAttribute("aria-pressed", "true");
    for (const name of ["Monthly", "3+ months"]) fireEvent.click(stays.getByRole("button", { name }));
    fireEvent.click(continueButton());
    expect(screen.getByText("Pick at least one stay length you accept.", { selector: "[role=alert], p, div" })).toBeTruthy();
    for (const name of ["Weekly", "Monthly", "3+ months"]) fireEvent.click(stays.getByRole("button", { name }));
    fireEvent.click(continueButton());

    expect(screen.getByRole("heading", { name: "What's there?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "WiFi" }));
    fireEvent.click(continueButton());

    expect(screen.getByText("Step 5 of 8")).toBeInTheDocument();
    expect(screen.getByText("Optional · Up to 8 photos · 10 MB each")).toBeInTheDocument();

    fireEvent.click(dockBack());
    fireEvent.click(dockBack());
    expect(group(/Parking/).getByRole("radio", { name: "No" })).toBeChecked();
    expect(group("Are pets allowed?").getByRole("radio", { name: "Yes" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Semi-furnished" })).toBeChecked();
    fireEvent.click(continueButton());
    expect(screen.getByRole("checkbox", { name: "WiFi" })).toBeChecked();
    fireEvent.click(continueButton());
    fireEvent.click(screen.getByRole("button", { name: "Save & continue" }));

    await waitFor(() => expect(create.mock.calls[0]?.[0]).toEqual(expect.objectContaining({
      variant_id: "apartment",
      title: "Lake View",
      location_text: "Hyderabad",
      structured_fields: {
        parking: false,
        furnishing: "Semi furnished",
        wifi: true,
        ...RULE_ANSWERS,
        accepted_stays: ["WEEK", "MONTH", "LONG"],
      },
      image_urls: [],
    })));
    client.clear();
  });

  it("stays on a page until its required answer is given", () => {
    renderWithClient(
      <PropertyCreateFlow propertyTypes={propertyTypes} defaultLocation="Hyderabad" exitHref="/stays" />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Apartments" }));
    fireEvent.click(continueButton());
    fireEvent.click(continueButton());

    expect(screen.getByRole("alert")).toHaveTextContent("Give your property a name guests will recognise.");
    expect(screen.getByText("Step 2 of 8")).toBeInTheDocument();
  });

  it("leaves for where the host came from when they go back from the first page", () => {
    renderWithClient(
      <PropertyCreateFlow propertyTypes={propertyTypes} defaultLocation="" exitHref="/home" />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Back" })[0]!);
    expect(router.push).toHaveBeenCalledWith("/home");
  });

  it("follows the browser's back gesture to the page before", () => {
    renderWithClient(
      <PropertyCreateFlow propertyTypes={propertyTypes} defaultLocation="Hyderabad" exitHref="/stays" />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Apartments" }));
    fireEvent.click(continueButton());
    expect(screen.getByText("Step 2 of 8")).toBeInTheDocument();

    window.history.replaceState(null, "", "/stays/new?step=type");
    fireEvent(window, new PopStateEvent("popstate"));
    expect(screen.getByText("Step 1 of 8")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Apartments" })).toBeChecked();
  });
});

describe("editing a saved property's page", () => {
  const saved = {
    id: "property-1",
    variant: "apartment",
    title: "Lake View",
    location_text: "Gachibowli, Hyderabad",
    description: "",
    latitude: null,
    longitude: null,
    custom_amenities: [],
    media: [],
    structured_fields: { parking: true, furnishing: "Fully furnished", wifi: true, tenant_preference: "FAMILY" },
  } as unknown as StayProperty;

  it("saves the page's answers with everything else the property already holds", async () => {
    const update = vi.mocked(updatePartnerStayProperty);
    update.mockReset();
    update.mockResolvedValue(saved);
    const onSaved = vi.fn();
    const { client } = renderWithClient(
      <PropertyDetailsEditor property={saved} variant={propertyTypes[0]!.variant} step="about" onBack={vi.fn()} onSaved={onSaved} />,
    );

    expect(group(/Parking/).getByRole("radio", { name: "Yes" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Family" })).toBeChecked();
    fireEvent.click(group(/Parking/).getByRole("radio", { name: "No" }));
    // A property saved before house rules were asked must answer them now.
    fireEvent.click(screen.getByRole("button", { name: "Save & continue" }));
    expect(update).not.toHaveBeenCalled();
    answerHouseRules();
    fireEvent.click(screen.getByRole("button", { name: "Save & continue" }));

    // The server replaces these answers whole, so the amenity and tenant answers go too.
    await waitFor(() => expect(update).toHaveBeenCalledWith("property-1", {
      structured_fields: {
        parking: false,
        furnishing: "Fully furnished",
        wifi: true,
        tenant_preference: "FAMILY",
        ...RULE_ANSWERS,
        // Not answered before, so the stays its type suggests are saved once confirmed.
        accepted_stays: ["MONTH", "LONG"],
      },
    }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    client.clear();
  });
});
