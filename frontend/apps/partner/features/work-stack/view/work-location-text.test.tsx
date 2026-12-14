import { I18nProvider } from "@vsolve/ui";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { catalogs } from "@/i18n/catalogs";
import { WorkLocationText } from "./work-location-text";

afterEach(cleanup);

describe("expandable work address", () => {
  it("expands and collapses the complete address without losing any location text", () => {
    const address = "Demo Plot 14, Construction UI Test Site, Gachibowli, Hyderabad, Telangana, 500032";
    render(<I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}><WorkLocationText address={address} /></I18nProvider>);
    const toggle = screen.getByRole("button", { name: /View full address/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText(address)).toHaveClass("line-clamp-2");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(address)).not.toHaveClass("line-clamp-2");
    fireEvent.click(screen.getByRole("button", { name: /Show less/ }));
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText(address)).toBeInTheDocument();
  });
});
