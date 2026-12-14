import { ApiNetworkError } from "@vsolve/api-client";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { RequestRowView, TimelineEventView } from "../adapters";
import { RequestDetail } from "./request-detail";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    back: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

/**
 * One request's page.
 *
 * The property worth a test is the split: the header and the record fail
 * separately, so a timeline that will not load cannot hide the fact that the
 * request closed and the Customer is owed a refund.
 *
 * Fixtures live here and nowhere else — execution plan §2.
 */

function request(overrides: Partial<RequestRowView> = {}): RequestRowView {
  return {
    id: "req-1",
    title: "Housekeeping staff",
    status: "CLOSED_SLA_BREACH",
    deadlineAt: null,
    serviceBy: "2026-08-24",
    teaserCount: 0,
    closure: "SLA_BREACH",
    lastActivityAt: null,
    lifecycleExplanation: "You are hiring people for a period of time.",
    categorySlug: "housekeeping-staff",
    ...overrides,
  };
}

const SUBMITTED: TimelineEventView = {
  id: "e1",
  at: "2026-08-10T09:31:02Z",
  type: "REQUIREMENT_SUBMITTED",
  detail: {},
};

function renderDetail(props: Partial<Parameters<typeof RequestDetail>[0]> = {}) {
  return render(
    <RequestDetail
      request={request()}
      isRequestPending={false}
      requestError={null}
      events={[SUBMITTED]}
      isTimelinePending={false}
      timelineError={null}
      onRetryRequest={vi.fn()}
      onRetryTimeline={vi.fn()}
      {...props}
    />,
  );
}

describe("the two reads fail independently", () => {
  it("shows one recovery panel when both reads fail without a usable record", () => {
    renderDetail({
      request: null,
      requestError: new ApiNetworkError("offline", null),
      events: [],
      timelineError: new ApiNetworkError("offline", null),
    });

    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.queryByText("What has happened")).not.toBeInTheDocument();
    expect(screen.queryByText(/Nobody sees your phone number/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to requests/i })).toHaveAttribute("href", "/requests");
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("still states the closure when the timeline will not load", () => {
    renderDetail({ events: [], timelineError: new ApiNetworkError("offline", null) });

    expect(screen.getAllByText(/we missed our deadline/i)[0]).toBeInTheDocument();
    expect(screen.getAllByText(/refunded in full/i)[0]).toBeInTheDocument();
  });

  it("still shows the record when the request header will not load", () => {
    renderDetail({ request: null, requestError: new ApiNetworkError("offline", null) });

    expect(screen.getByText(/connection lost/i)).toBeInTheDocument();
    expect(screen.getByText(/you sent this request/i)).toBeInTheDocument();
  });

  it("does not present a loading header as a missing request", () => {
    renderDetail({ request: null, isRequestPending: true });

    expect(screen.getByText(/loading this request/i)).toBeInTheDocument();
    expect(screen.queryByText(/connection lost/i)).not.toBeInTheDocument();
  });
});

describe("the header", () => {
  it("offers support on a closure that is our fault", () => {
    renderDetail({ supportAction: <button type="button">Talk to us</button> });

    expect(screen.getAllByRole("button", { name: /talk to us/i })[0]).toBeInTheDocument();
  });

  it("withholds support on a closure that is not", () => {
    renderDetail({
      request: request({ status: "CLOSED_NO_SUPPLY", closure: "NO_SUPPLY" }),
      supportAction: <button type="button">Talk to us</button>,
    });

    expect(screen.queryByRole("button", { name: /talk to us/i })).not.toBeInTheDocument();
    expect(screen.getByText(/nobody available/i)).toBeInTheDocument();
  });

  it("counts quotes without naming who sent them", () => {
    renderDetail({
      request: request({ status: "QUOTES_READY", closure: null, teaserCount: 2 }),
    });

    expect(screen.getAllByText(/Quotes waiting/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText("2").length).toBeGreaterThan(0);
  });

  it("places the quote comparison action beside the request heading", () => {
    renderDetail({
      headerAction: <a href="/requests/req-1/quotes">Compare Quotes</a>,
    });

    expect(screen.getByRole("link", { name: "Compare Quotes" })).toHaveAttribute(
      "href",
      "/requests/req-1/quotes",
    );
  });

  it("renders a back button to navigate to the previous view", () => {
    renderDetail();
    expect(screen.getByRole("button", { name: "Go back" })).toBeInTheDocument();
  });
});
