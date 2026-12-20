import { render, screen } from "@testing-library/react";
import { formatMoney } from "@vsolve/ui";
import { describe, expect, it } from "vitest";

import type { Schemas } from "@vsolve/api-client";

import { CancellationTerms } from "./cancellation-terms";

type Policy = Schemas["PublishedCancellationPolicy"];

function band(code: string, condition_text: string, amount_paise: number) {
  return { code, condition_text, fee: { amount_paise, currency: "INR" } };
}

const policy = {
  code: "technician-default",
  version: 3,
  effective_from: "2026-12-01T00:00:00Z",
  bands: [
    band("free", "More than 24 hrs before", 0),
    band("late", "24 hrs to 2 hrs before", 4_900),
    band("no-show", "After the professional arrives and waits for you", 149_900),
  ],
  reschedule_free_notice_hours: 4,
  quality_dispute_window_hours: 48,
} as Policy;

describe("CancellationTerms", () => {
  it("shows one row per band, with Free for a zero fee", () => {
    render(<CancellationTerms policy={policy} />);

    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("More than 24 hrs before");
    expect(rows[0]).toHaveTextContent("Free");
  });

  it("formats a fee in rupees from the server's paise", () => {
    render(<CancellationTerms policy={policy} />);

    expect(screen.getByText(formatMoney(4_900))).toBeInTheDocument();
    expect(screen.getByText(formatMoney(149_900))).toBeInTheDocument();
    expect(formatMoney(4_900)).toMatch(/₹49/);
  });

  it("states the free reschedule window and links to the full policy", () => {
    render(<CancellationTerms policy={policy} />);

    expect(screen.getByText("Reschedule free up to 4 hrs before.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Full cancellation policy/ })).toHaveAttribute(
      "href",
      "/refund-policy",
    );
  });

  it("shows skeleton rows while the policy loads", () => {
    render(<CancellationTerms policy={undefined} isLoading />);

    expect(screen.getByRole("heading", { name: "Cancellation policy" })).toBeInTheDocument();
    expect(screen.getByTestId("cancellation-terms-loading")).toBeInTheDocument();
    expect(screen.queryByText("Free")).not.toBeInTheDocument();
  });

  it("hides the whole section when the policy failed to load or has no bands", () => {
    const failed = render(<CancellationTerms policy={undefined} isLoading={false} />);
    expect(failed.container).toBeEmptyDOMElement();
    failed.unmount();

    const missing = render(<CancellationTerms policy={null} />);
    expect(missing.container).toBeEmptyDOMElement();
    missing.unmount();

    const empty = render(<CancellationTerms policy={{ ...policy, bands: [] }} />);
    expect(empty.container).toBeEmptyDOMElement();
  });
});
