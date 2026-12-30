import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => ({}) }));

const { canRecordChargeback } = await import("./chargeback-action");

const PAID_ONLINE = { online_paise: 25_893 };

describe("where the chargeback button is offered", () => {
  it("offers it on the fees the chargeback command accepts", () => {
    expect(canRecordChargeback({ item: "Crew booking fee: Painting", ...PAID_ONLINE })).toBe(true);
    expect(canRecordChargeback({ item: "Quote unlock: Interiors", ...PAID_ONLINE })).toBe(true);
    expect(canRecordChargeback({ item: "Visit plan", ...PAID_ONLINE })).toBe(true);
  });

  it("does not offer it on vendor money", () => {
    expect(canRecordChargeback({ item: "Project stage: Interiors", ...PAID_ONLINE })).toBe(false);
    expect(canRecordChargeback({ item: "Site visit fee: Interiors", ...PAID_ONLINE })).toBe(false);
  });

  it("does not offer it when no money went through the bank: a coupon, V Coins or the wallet covered it", () => {
    expect(canRecordChargeback({ item: "Crew booking fee: Painting", online_paise: 0 })).toBe(false);
  });
});
