import { headerOverlap } from "./below-header";
import { placeParts, withoutPlusCode } from "./place-parts";

describe("a place's name and the rest of its address", () => {
  it("takes the part before the first comma as the name", () => {
    expect(
      placeParts("Sri suryanarayana Nilayam, Plot no 432,Road no 45, Gopan Pally, Gachibowli, Hyderabad, Telangana 500032, India"),
    ).toEqual({
      name: "Sri suryanarayana Nilayam",
      rest: "Plot no 432, Road no 45, Gopan Pally, Gachibowli, Hyderabad, Telangana 500032, India",
    });
  });

  it("leaves out a Plus Code and keeps a bare door number with its road", () => {
    expect(placeParts("C8M6+69F, 451, Road No. 40, Journalists Colony Phase 3, Hyderabad")).toEqual({
      name: "451, Road No. 40",
      rest: "Journalists Colony Phase 3, Hyderabad",
    });
    expect(placeParts("C8M6+69F, Kapil Towers, Nanakramguda")).toEqual({ name: "Kapil Towers", rest: "Nanakramguda" });
  });

  it("keeps an address without a comma as the name alone", () => {
    expect(placeParts("  Boat jetty ")).toEqual({ name: "Boat jetty", rest: "" });
  });

  it("never gives an empty name", () => {
    expect(placeParts(", Gachibowli")).toEqual({ name: "Gachibowli", rest: "" });
    expect(placeParts("C8M6+69F")).toEqual({ name: "C8M6+69F", rest: "" });
  });

  it("drops only a Plus Code at the start of the address", () => {
    expect(withoutPlusCode("C8M6+69F, 451, Road No. 40")).toBe("451, Road No. 40");
    expect(withoutPlusCode("Road No. 40, C8M6+69F")).toBe("Road No. 40, C8M6+69F");
  });
});

describe("a page under the header", () => {
  it("is padded by what the header covers, and never by less than nothing", () => {
    expect(headerOverlap(98, 0)).toBe(98);
    expect(headerOverlap(98, 98)).toBe(0);
    expect(headerOverlap(98, 120)).toBe(0);
  });
});
