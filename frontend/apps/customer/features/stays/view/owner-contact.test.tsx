import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { OwnerContact } from "./owner-contact";

describe("the owner's number on enquiries and visits", () => {
  it("says it is hidden and links to the property to unlock it", () => {
    render(<OwnerContact hostName="Verified owner" hostPhone="" propertySlug="pg" />);
    expect(screen.getByText("Owner's number is hidden")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Unlock on the property page" })).toHaveAttribute(
      "href",
      "/stays/pg",
    );
    expect(screen.queryByRole("link", { name: "Call" })).toBeNull();
  });

  it("shows the number and Call once unlocked", () => {
    render(<OwnerContact hostName="Sai" hostPhone="+919900000044" propertySlug="pg" />);
    expect(screen.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:+919900000044");
  });
});
