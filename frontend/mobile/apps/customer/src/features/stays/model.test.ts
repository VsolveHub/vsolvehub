// Ported from frontend/apps/customer/features/stays/model.test.ts
import {
  formatPhone,
  formatStayBookingDate,
  getEnquiryStatusBadge,
  reviewPhotoUrls,
  roomOccupancyLabel,
  startingPriceText,
  unitPriceText,
  type StayUnit,
} from "./model";

describe("roomOccupancyLabel", () => {
  it("describes a hotel room by the guests it fits, never as shared", () => {
    // Older hotel rooms may still carry a sharing count; guests must not see "2 sharing".
    expect(roomOccupancyLabel({ sharing_count: 2, max_guests: 3 }, "PRIVATE")).toBe(
      "Up to 3 guests",
    );
    expect(roomOccupancyLabel({ sharing_count: 1, max_guests: 1 }, "PRIVATE")).toBe(
      "Up to 1 guest",
    );
  });

  it("describes a PG room by how many people share it", () => {
    expect(roomOccupancyLabel({ sharing_count: 2, max_guests: 2 }, "SHARED")).toBe("2 sharing");
    expect(roomOccupancyLabel({ sharing_count: 1, max_guests: 1 }, "SHARED")).toBe(
      "Private room",
    );
  });

  it("falls back to the sharing count for an unclassified stay type", () => {
    expect(roomOccupancyLabel({ sharing_count: 3, max_guests: 3 }, "MIXED")).toBe("3 sharing");
    expect(roomOccupancyLabel({}, undefined)).toBe("Private room");
  });
});

describe("reviewPhotoUrls", () => {
  it("keeps only text links", () => {
    expect(reviewPhotoUrls(["https://a/1.jpg", 3, null])).toEqual(["https://a/1.jpg"]);
    expect(reviewPhotoUrls({})).toEqual([]);
  });
});

describe("enquiry launch prices", () => {
  it("keeps every entered period and its order without converting hourly prices to monthly", () => {
    const unit = { prices: [{ period: "HOUR", amount_paise: 100_000 }, { period: "MONTH", amount_paise: 650_000 }], price_basis: "PER_BED" } as StayUnit;
    expect(unitPriceText(unit)).toBe("₹1,000/hour per bed · ₹6,500/month");
    expect(startingPriceText({ starting_price: { period: "MONTH", amount_paise: 650_000 } })).toBe("₹6,500/month");
    expect(startingPriceText({ starting_price: null })).toBe("Price on enquiry");
    expect(startingPriceText({ starting_price: { period: "MONTH", amount_paise: 100_050 } })).toBe("₹1,000.50/month");
  });
});

// App only: helpers the app keeps in its model (see model.ts).
describe("customer website stays booking copy and formatting", () => {
  it("uses the website's submitted-enquiry status label", () => {
    expect(getEnquiryStatusBadge("SUBMITTED").label).toBe("Sent · The host will call you");
  });

  it("formats Indian phone numbers like the website and preserves other formats", () => {
    expect(formatPhone("+919955550001")).toBe("+91 99555 50001");
    expect(formatPhone("080 1234 5678")).toBe("080 1234 5678");
  });

  it("formats booking dates in Indian order without shifting date-only values", () => {
    expect(formatStayBookingDate("2026-11-26")).toBe("26/11/2026");
    expect(formatStayBookingDate(undefined)).toBe("");
  });
});
