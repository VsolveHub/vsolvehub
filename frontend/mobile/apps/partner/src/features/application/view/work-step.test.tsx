import { fireEvent, render } from "@testing-library/react-native";
import { I18nProvider } from "@vsolve/mobile-ui";
import type { OfferableService, WorkRequestDraft } from "@vsolve/query/native";

import { catalogs } from "../../../i18n/catalogs";
import { WorkStep } from "./work-step";

const mockUpdate = jest.fn();
let mockDraft = {
  displayName: "",
  biography: "",
  experienceYears: 0,
  skillCodes: [] as string[],
  serviceVariantIds: [] as string[],
  serviceAreaIds: [] as string[],
  requestedPostalCodes: [] as string[],
  consents: [],
  workRequests: [] as WorkRequestDraft[],
};

jest.mock("./application-editor", () => ({
  useApplicationEditor: () => ({ draft: mockDraft, update: mockUpdate, isReadOnly: false }),
  useProceedDisabled: jest.fn(),
}));
jest.mock("../reference-queries", () => ({
  useApplicationReference: () => ({
    isPending: false,
    isError: false,
    refetch: jest.fn(),
    skills: [
      { id: "s1", code: "carpenter", name: "Carpenter", description: "" },
      { id: "s2", code: "gas-technician", name: "Gas technician", description: "" },
    ],
  }),
}));

const categories = [{ id: "c1", slug: "technician", name: "Technician", iconKey: "", imageUrl: "" }];

function row(
  serviceId: string,
  serviceName: string,
  variantId: string,
  overrides: Partial<OfferableService> = {},
): OfferableService {
  return {
    serviceId,
    serviceName,
    variantId,
    variantCode: variantId,
    variantName: "Standard",
    categoryName: "Technician",
    requiredSkillCode: "",
    groupId: "g-appliances",
    groupName: "Appliances",
    groupImageUrl: "",
    groupIconKey: "",
    groupDisplayOrder: 1,
    workKind: "FIXED_PRICE",
    asks: [],
    questions: [],
    requiresInsurance: false,
    ...overrides,
  };
}

const services = [
  row("stove", "Gas Stove Repair", "v-2", { requiredSkillCode: "gas-technician", variantName: "2 burner" }),
  row("stove", "Gas Stove Repair", "v-3", { requiredSkillCode: "gas-technician", variantName: "3 burner" }),
  row("mason", "Mason", "v-mason", {
    groupId: "g-labour",
    groupName: "Construction labour",
    groupDisplayOrder: 2,
    workKind: "TEAM_WORK",
    asks: ["max_crew_size"],
    requiresInsurance: true,
  }),
];

async function show() {
  return render(
    <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
      <WorkStep mainCategories={categories} services={services} />
    </I18nProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDraft = { ...mockDraft, skillCodes: [], serviceVariantIds: [], workRequests: [] };
});

describe("Work you do", () => {
  it("shows the photo tiles with how each one's work comes in, not a list of variants", async () => {
    const { getAllByText, getByText, queryByText } = await show();
    expect(getByText("Appliances")).toBeTruthy();
    expect(getByText("Construction labour")).toBeTruthy();
    // Once in the legend, once on the tile.
    expect(getAllByText("Team work · paid per day")).toHaveLength(2);
    expect(queryByText("2 burner")).toBeNull();
  });

  it("tapping a fixed-price tile saves every job in it and the trades they need", async () => {
    const { getByLabelText } = await show();
    await fireEvent.press(getByLabelText("Appliances"));
    const patch = mockUpdate.mock.calls[0][0] as {
      serviceVariantIds: string[];
      skillCodes: string[];
      workRequests: WorkRequestDraft[];
    };
    expect([...patch.serviceVariantIds].sort()).toEqual(["v-2", "v-3"]);
    expect(patch.skillCodes).toEqual(["carpenter", "gas-technician"]);
    expect(patch.workRequests).toEqual([]);
  });

  it("tapping a team-work tile asks for it as work, with no trade", async () => {
    const { getByLabelText } = await show();
    await fireEvent.press(getByLabelText("Construction labour"));
    const patch = mockUpdate.mock.calls[0][0] as {
      serviceVariantIds: string[];
      skillCodes: string[];
      workRequests: WorkRequestDraft[];
    };
    expect(patch.serviceVariantIds).toEqual([]);
    expect(patch.skillCodes).toEqual([]);
    expect(patch.workRequests).toEqual([
      { variantId: "v-mason", maxCrewSize: null, maxProjectValuePaise: null, answers: {} },
    ]);
  });

  it("tapping a picked tile again takes it off", async () => {
    mockDraft = { ...mockDraft, skillCodes: ["carpenter", "gas-technician"], serviceVariantIds: ["v-2", "v-3"] };
    const { getByLabelText } = await show();
    await fireEvent.press(getByLabelText("Appliances"));
    const patch = mockUpdate.mock.calls[0][0] as { serviceVariantIds: string[]; skillCodes: string[] };
    expect(patch.serviceVariantIds).toEqual([]);
    expect(patch.skillCodes).toEqual([]);
  });
});
