// Ported from frontend/apps/customer/features/catalog/tool-icons.test.tsx, components/icon-tile-grid.test.tsx
// and service-faqs.test.ts (the parts for the service sheet sections)
import type { ServiceDetail } from "./client-queries";
import { buildServiceFaqs, serverFaqs } from "./service-faqs";
import { keepReadyItems, serviceEquipment } from "./service-prep";
import { KEEP_READY_ICON_FALLBACK, TOOL_ICON_FALLBACK, toolIconKey, toolLabel } from "./tool-icons";

type Policy = ServiceDetail["policies"][number];

function policy(kind: Policy["kind"], text: string, display_order: number, title = ""): Policy {
  return { id: `${kind}-${text}`, kind, title, text, display_order, image_url: "" } as Policy;
}

describe("toolIconKey", () => {
  // Which icon a label gets is tested in frontend/packages/query/src/service-sheet-icons.test.ts,
  // shared with the website; these check the app uses that lookup.
  it.each([
    ["Screwdriver set", "phosphor:screwdriver"],
    ["Drill", "google:tools_power_drill"],
    ["Ladder or stool", "phosphor:ladder"],
    ["Two clean towels", "phosphor:towel"],
    ["Cordless drill", "google:tools_power_drill"],
  ])("%s → %s", (label, key) => {
    expect(toolIconKey(label)).toBe(key);
  });

  it("uses the caller's fallback when nothing matches", () => {
    expect(toolIconKey("Sealant gun")).toBe(TOOL_ICON_FALLBACK);
    expect(toolIconKey("Sealant gun", KEEP_READY_ICON_FALLBACK)).toBe(KEEP_READY_ICON_FALLBACK);
  });

  it("capitalises only the first letter of a label", () => {
    expect(toolLabel("screwdriver set")).toBe("Screwdriver set");
    expect(toolLabel("MCB tester")).toBe("MCB tester");
  });
});

describe("serviceEquipment", () => {
  it("combines every option's tools in option order, without duplicates", () => {
    expect(
      serviceEquipment([
        { equipment: ["screwdriver set", "drill"] },
        { equipment: ["Drill", "measuring tape"] },
        {},
      ]),
    ).toEqual(["screwdriver set", "drill", "measuring tape"]);
  });
});

describe("keepReadyItems", () => {
  it("takes only the keep-ready rows, in display order", () => {
    expect(
      keepReadyItems([
        policy("CUSTOMER_PROVIDES", "Clear work area", 2),
        policy("EXCLUDED", "Spare parts", 1),
        policy("CUSTOMER_PROVIDES", "Power point", 1),
      ]),
    ).toEqual(["Power point", "Clear work area"]);
  });
});

describe("buildServiceFaqs with written questions", () => {
  const service = {
    name: "Cupboard / Hinge Repair",
    starting_price: { amount_paise: 29900, currency: "INR" },
    request_archetypes: [],
    variants: [{ id: "v1", name: "Standard", task_lines: [] }],
    policies: [
      policy("FAQ", "Quoted first.", 2, "What if the hinge needs replacing?"),
      policy("FAQ", "No, they are quoted first.", 1, "Are spare parts included?"),
      policy("FAQ", "Yes, from Your bookings.", 3, "can i cancel?"),
    ],
  } as unknown as ServiceDetail;

  it("puts the written questions first, in display order, and drops repeats", () => {
    const questions = buildServiceFaqs(service).map((faq) => faq.question);

    expect(questions.slice(0, 3)).toEqual([
      "Are spare parts included?",
      "What if the hinge needs replacing?",
      "can i cancel?",
    ]);
    expect(questions).not.toContain("Can I cancel?");
  });

  it("skips a written row with no question or no answer", () => {
    expect(serverFaqs([policy("FAQ", "Answer", 1, ""), policy("FAQ", " ", 2, "Question")])).toEqual([]);
  });
});
