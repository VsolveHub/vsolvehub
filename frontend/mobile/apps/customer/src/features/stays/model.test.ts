import { formatPhone, formatStayBookingDate, getEnquiryStatusBadge } from "./model";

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
