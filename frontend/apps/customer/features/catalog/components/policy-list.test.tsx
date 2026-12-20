import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ServiceDetail } from "../queries";
import { PolicyList } from "./policy-list";

type Policy = ServiceDetail["policies"][number];

function policy(kind: Policy["kind"], text: string, title = "", display_order = 1): Policy {
  return { id: `${kind}-${text}`, kind, title, text, display_order, image_url: "" } as Policy;
}

const policies: Policy[] = [
  policy("INCLUDED", "Labour for the approved repair"),
  policy("EXCLUDED", "Spare parts, quoted once approved"),
  policy("GOOD_TO_KNOW", "Extra work is approved by you before it starts"),
  policy("CUSTOMER_PROVIDES", "Power point"),
  policy("FAQ", "No. Parts are quoted first.", "Are spare parts included?"),
  policy("PROCESS", "We inspect the fault", "Inspection"),
];

describe("PolicyList", () => {
  it('calls the notes "Please note", not "Good to know"', () => {
    render(<PolicyList policies={policies} />);

    expect(screen.getByRole("heading", { name: "Please note" })).toBeInTheDocument();
    expect(screen.queryByText("Good to know")).not.toBeInTheDocument();
    expect(screen.getByText("Extra work is approved by you before it starts")).toBeInTheDocument();
  });

  it("never lists the keep-ready, question or process rows", () => {
    render(<PolicyList policies={policies} />);

    expect(screen.queryByText("Power point")).not.toBeInTheDocument();
    expect(screen.queryByText("Are spare parts included?")).not.toBeInTheDocument();
    expect(screen.queryByText("No. Parts are quoted first.")).not.toBeInTheDocument();
    expect(screen.queryByText("We inspect the fault")).not.toBeInTheDocument();
  });

  it("shows only the kinds it is given", () => {
    render(<PolicyList policies={policies} kinds={["INCLUDED", "EXCLUDED"]} />);

    expect(screen.getByRole("heading", { name: "What's included" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Not included" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Please note" })).not.toBeInTheDocument();
  });

  it("renders nothing when none of its kinds has a line", () => {
    const { container } = render(
      <PolicyList policies={[policy("FAQ", "Answer", "Question")]} kinds={["GOOD_TO_KNOW"]} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
