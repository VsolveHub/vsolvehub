// Ported from frontend/apps/customer/features/catalog/tool-icons.test.tsx, components/icon-tile-grid.test.tsx
// and service-faqs.test.ts (the parts for the service sheet sections)
import type { ServiceDetail } from "./client-queries";
import { buildServiceFaqs, serverFaqs } from "./service-faqs";
import { keepReadyItems, serviceEquipment } from "./service-prep";
import { toolIconKey, toolLabel } from "./tool-icons";

type Policy = ServiceDetail["policies"][number];

function policy(kind: Policy["kind"], text: string, display_order: number, title = ""): Policy {
  return { id: `${kind}-${text}`, kind, title, text, display_order, image_url: "" } as Policy;
}

describe("toolIconKey", () => {
  it.each([
    ["drill", "drill"],
    ["Power drill", "drill"],
    ["screwdriver set", "screwdriver"],
    ["measuring tape", "ruler"],
    ["Ladder or stool", "ladder"],
    ["multimeter", "multimeter"],
    ["voltage tester", "tester"],
    ["paint roller", "paint-roller"],
    ["Clear work area", "move"],
    ["Power point", "plug-zap"],
    ["Water supply", "droplets"],
  ])("%s → %s", (label, key) => {
    expect(toolIconKey(label)).toBe(key);
  });

  it("gives a label nothing matches the wrench", () => {
    expect(toolIconKey("sealant gun")).toBe("wrench");
  });

  it("uses the caller's fallback when nothing matches", () => {
    expect(toolIconKey("Shelves emptied", "circle-check")).toBe("circle-check");
    expect(toolIconKey("Running water", "circle-check")).toBe("droplets");
  });

  // The same cases as the website's tool-icons.test.tsx: the two rule lists must match.
  it.each([
    ["Clamp meter", "gauge"],
    ["Medical records", "stethoscope"],
    ["Warranty card, if any", "file-text"],
    ["Plants moved aside", "move"],
    ["Design catalogue", "file-text"],
    ["Two clean towels", "shirt"],
    ["Storage boxes", "package"],
    ["Pet's leash & collar", "paw-print"],
    ["Floor cleared", "move"],
    ["Ironing board", "shirt"],
    ["Vaccination card", "stethoscope"],
  ])("matches words, not fragments: %s → %s", (label, key) => {
    expect(toolIconKey(label)).toBe(key);
  });

  it.each([
    ["Hair dryer", "wind"],
    ["Facial kit", "sparkles"],
    ["Hair extensions", "sparkles"],
    ["Wax heater", "flame"],
    ["Pruning shears", "scissors"],
    ["Bootable USB drive", "hard-drive"],
    ["Suction tanker", "car"],
    ["WiFi name & password", "wifi"],
    ["Screen lock code", "key"],
    ["Site contact person", "smartphone"],
    ["Event date & venue", "calendar-clock"],
    ["Work location", "map-pin"],
    ["Guest count", "users"],
    ["List of jobs", "list-checks"],
    ["Design ideas", "lightbulb"],
    ["New part, if bought", "package"],
    ["Outdoor unit access", "move"],
    ["MCB board access", "plug-zap"],
    ["Main valve access", "droplets"],
    ["Room sizes, if known", "ruler"],
  ])("knows the service-sheet vocabulary: %s → %s", (label, key) => {
    expect(toolIconKey(label)).toBe(key);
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
