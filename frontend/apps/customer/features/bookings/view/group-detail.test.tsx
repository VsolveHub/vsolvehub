import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { noRefundDue, refundDetail, refundSummary, tracking } from "@/features/payment/refund-fixtures";

import { group, paidSummary, refusal, unit, unitLine } from "../fixtures";

/**
 * The Booking Group screen.
 *
 * The assertions below are chosen for what they prevent, not for coverage:
 *
 *  - A partially held group must never read as partial success. Under
 *    `ALL_OR_NOTHING` two of three professionals means nothing is booked, and a
 *    customer who believes otherwise plans their day around visits that may
 *    never happen.
 *  - The recovery action must come from the server. Inferring it from `status`
 *    is a second implementation of a Django rule, and the first disagreement
 *    offers the customer an action that will be refused.
 *  - A cancellation must carry the version on screen, and a refused one must
 *    send the customer back to truth rather than to a retry.
 */

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

// The refund read has its own tests (`@vsolve/query`); here only what the page does with it.
let refunds = tracking();
vi.mock("@/features/payment/refund-queries", () => ({ useBookingRefunds: () => refunds }));

const { BookingGroupDetail } = await import("./group-detail");

function ok<T>(data: T) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

const ratingSummary = {
  subject_kind: "CATALOG_BOOKING" as const,
  subject_id: "booking-1",
  can_rate: false,
  counterparty_label: "Blockage Pro",
  my_rating: null,
  ratings: [],
};

const feedbackSummary = {
  subject_kind: "CATALOG_BOOKING" as const,
  subject_id: "booking-1",
  can_submit: false,
  my_feedback: null,
  available_tags: [
    { code: "ALL_GOOD", label: "All good", is_exclusive: true },
    { code: "PRICE_UNCLEAR", label: "Pricing wasn't clear", is_exclusive: false },
    { code: "APP_PROBLEM", label: "The app was slow", is_exclusive: false },
  ],
};

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function renderDetail() {
  return render(<BookingGroupDetail groupId="group-1" />, { wrapper });
}

beforeEach(() => {
  window.sessionStorage.clear();
  refunds = tracking();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  for (const method of Object.values(client)) method.mockReset();
});

afterEach(() => {
  queryClient.clear();
});

describe("navigation", () => {
  it("links back to the canonical Bookings page", async () => {
    client.GET.mockResolvedValue(ok(group()));

    renderDetail();

    expect(await screen.findByRole("link", { name: "Back to Bookings" })).toHaveAttribute(
      "href",
      "/activity",
    );
  });
});

describe("every unit is rendered on its own terms", () => {
  it("shows each visit with its own status, timing and lines", async () => {
    client.GET.mockResolvedValue(
      ok(
        group({
          units: [
            unit({ id: "fu-1", position: 0, status: "HELD" }),
            unit({
              id: "fu-2",
              position: 1,
              status: "MATCHING",
              lines: [unitLine({ id: "ul-2", label: "Geyser repair" })],
            }),
          ],
        }),
      ),
    );

    renderDetail();

    expect(await screen.findByRole("heading", { name: "Visit 1 of 2" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Visit 2 of 2" })).toBeInTheDocument();
    expect(screen.getByText("Professional held")).toBeInTheDocument();
    expect(screen.getByText("Finding a professional")).toBeInTheDocument();
    // On the visit card and its payment line.
    expect(screen.getAllByText("Geyser repair").length).toBeGreaterThan(0);
  });

  it("does not let one failed visit make the others look failed", async () => {
    client.GET.mockResolvedValue(
      ok(
        group({
          status: "REPLAN_REQUIRED",
          recovery_action: "REPLAN",
          units: [
            unit({ id: "fu-1", position: 0, status: "HELD" }),
            unit({ id: "fu-2", position: 1, status: "FAILED" }),
          ],
        }),
      ),
    );

    renderDetail();

    const first = (await screen.findByRole("heading", { name: "Visit 1 of 2" })).closest("li")!;
    const second = screen.getByRole("heading", { name: "Visit 2 of 2" }).closest("li")!;

    expect(within(first).getByText("Professional held")).toBeInTheDocument();
    expect(within(second).getByText("No professional found")).toBeInTheDocument();
  });
});

describe("partial holds are pending, never partial success", () => {
  it("says the search is still running", async () => {
    client.GET.mockResolvedValue(
      ok(
        group({
          status: "PARTIALLY_HELD",
          units: [
            unit({ id: "fu-1", position: 0, status: "HELD" }),
            unit({ id: "fu-2", position: 1, status: "MATCHING" }),
          ],
        }),
      ),
    );

    renderDetail();

    expect(
      await screen.findByRole("heading", { name: /still finding professionals/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/nothing is charged until a professional is found/i)).toBeInTheDocument();
  });

  it("states the count beside the all-or-nothing rule, never as progress alone", async () => {
    client.GET.mockResolvedValue(
      ok(
        group({
          status: "PARTIALLY_HELD",
          units: [
            unit({ id: "fu-1", position: 0, status: "HELD" }),
            unit({ id: "fu-2", position: 1, status: "MATCHING" }),
          ],
        }),
      ),
    );

    renderDetail();

    expect(await screen.findByText(/1 of 2 visits have a professional held/i)).toBeInTheDocument();
    expect(screen.getByText(/booked together or not at all/i)).toBeInTheDocument();
    // And never the words that would imply some of it is done.
    expect(screen.queryByText(/partially confirmed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/1 of 2 confirmed/i)).not.toBeInTheDocument();
  });
});

describe("recovery is read from the server", () => {
  it("renders the published action rather than one inferred from status", async () => {
    // The pairing is deliberately unusual: a MATCHING group whose server says
    // REPLAN. A client that inferred the action from `status` would show "wait".
    client.GET.mockResolvedValue(ok(group({ status: "MATCHING", recovery_action: "REPLAN" })));

    renderDetail();

    expect(await screen.findByTestId("recovery-action")).toHaveTextContent(
      /choose a new arrangement/i,
    );
    expect(screen.getByRole("link", { name: /choose a new arrangement/i })).toHaveAttribute(
      "href",
      "/cart",
    );
  });

  it("offers nothing at all when the server says there is nothing to do", async () => {
    client.GET.mockResolvedValue(ok(group({ status: "BOOKED", recovery_action: "NONE" })));

    renderDetail();
    // The visit card is headed by its service, beside the status chip.
    expect(await screen.findAllByRole("heading", { name: "Fan installation" })).not.toHaveLength(0);

    expect(screen.queryByTestId("recovery-action")).not.toBeInTheDocument();
    expect(screen.queryByText(/everything is confirmed/i)).not.toBeInTheDocument();
  });

  it("says payment is needed when the server says so", async () => {
    client.GET.mockResolvedValue(
      ok(group({ status: "PAYMENT_PENDING", recovery_action: "PAYMENT_REQUIRED" })),
    );

    renderDetail();
    expect(await screen.findByTestId("recovery-action")).toHaveTextContent(/payment is needed/i);
  });
});

describe("the screen says where the booking is", () => {
  it("tells the customer the search continues without the page, and nothing is charged yet", async () => {
    client.GET.mockResolvedValue(ok(group({ status: "MATCHING" })));

    renderDetail();

    expect(await screen.findByRole("heading", { name: "Finding your professional" })).toBeInTheDocument();
    expect(screen.getByText(/you can close this page/i)).toBeInTheDocument();
    expect(screen.getByText("Not charged yet — you pay once a professional is found.")).toBeInTheDocument();
    // No tracker, stepper or timeline: the status card says where things are (owner decision).
    expect(screen.queryByRole("list", { name: /progress/i })).not.toBeInTheDocument();
    // The old screen's jargon, and a by-hand refresh while nothing is live.
    expect(screen.queryByText(/live matching active/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /refresh now/i })).not.toBeInTheDocument();
  });

  it("names the service, not the number of visits", async () => {
    client.GET.mockResolvedValue(ok(group({ status: "MATCHING" })));

    renderDetail();

    expect(await screen.findByRole("heading", { level: 1, name: "Fan installation" })).toBeInTheDocument();
    expect(screen.queryByText(/^1 visit$/)).not.toBeInTheDocument();
  });

  it("does not keep a searching message on a booked visit", async () => {
    client.GET.mockResolvedValue(ok(group({ status: "BOOKED", recovery_action: "NONE" })));

    renderDetail();

    // The visit card is headed by its service, beside the status chip.
    expect(await screen.findAllByRole("heading", { name: "Fan installation" })).not.toHaveLength(0);
    expect(screen.queryByText(/you can close this page/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/everything is confirmed/i)).not.toBeInTheDocument();
  });

  it("has help for this booking", async () => {
    client.GET.mockResolvedValue(ok(group({ status: "MATCHING" })));

    renderDetail();

    expect(await screen.findByText("Need help with this booking?")).toBeInTheDocument();
  });
});

describe("payment is offered only when the server asks", () => {
  it("offers Pay when the server asks and there is a checkout", async () => {
    client.GET.mockResolvedValue(
      ok(group({ status: "PAYMENT_PENDING", recovery_action: "PAYMENT_REQUIRED" })),
    );

    renderDetail();

    expect((await screen.findAllByRole("button", { name: "Pay now" })).length).toBeGreaterThan(0);
  });

  it("does not infer payment from the status alone", async () => {
    client.GET.mockResolvedValue(ok(group({ status: "ALL_UNITS_HELD", recovery_action: "WAIT" })));

    renderDetail();

    expect(await screen.findByRole("heading", { name: "Professional found" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pay now" })).not.toBeInTheDocument();
  });

  it("removes Pay once the hold has ended, and says so", async () => {
    client.GET.mockResolvedValue(
      ok(
        group({
          status: "PAYMENT_PENDING",
          recovery_action: "PAYMENT_REQUIRED",
          units: [
            unit({
              status: "PAYMENT_PENDING",
              state_deadline: new Date(Date.now() - 60_000).toISOString(),
            }),
          ],
        }),
      ),
    );

    renderDetail();

    expect(
      await screen.findByText(/the hold on your professional ended before payment/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pay now" })).not.toBeInTheDocument();
  });

  it("withholds Pay when there is no checkout to pay against", async () => {
    client.GET.mockResolvedValue(
      ok(group({ status: "PAYMENT_PENDING", recovery_action: "PAYMENT_REQUIRED", checkout_id: null })),
    );

    renderDetail();

    expect(await screen.findByRole("heading", { name: "Professional found" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pay now" })).not.toBeInTheDocument();
  });
});

describe("cancelling", () => {
  it("confirms in a labelled dialog before doing anything", async () => {
    client.GET.mockResolvedValue(ok(group({ status: "MATCHING" })));

    renderDetail();
    fireEvent.click(await screen.findByRole("button", { name: /cancel booking/i }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAccessibleName(/cancel this booking\?/i);
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("needs a reason, none pre-selected, before it will cancel", async () => {
    client.GET.mockResolvedValue(ok(group({ status: "MATCHING" })));

    renderDetail();
    fireEvent.click(await screen.findByRole("button", { name: /cancel booking/i }));
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).getAllByRole("radio").every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
    expect(within(dialog).getByRole("button", { name: /cancel booking/i })).toBeDisabled();
  });

  it("sends the version currently on screen, with the reason and the note", async () => {
    client.GET.mockResolvedValue(ok(group({ status: "MATCHING", version: 4 })));
    client.POST.mockResolvedValue(ok(group({ status: "CANCELLED", version: 5 })));

    renderDetail();
    fireEvent.click(await screen.findByRole("button", { name: /cancel booking/i }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Pricing or budget concerns" }));
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: " Cheaper elsewhere " } });
    fireEvent.click(within(dialog).getByRole("button", { name: /cancel booking/i }));

    await waitFor(() => expect(client.POST).toHaveBeenCalled());
    expect(client.POST.mock.calls[0]![1].body).toEqual({
      expected_version: 4,
      reason: "PRICE",
      feedback: "Cheaper elsewhere",
    });
  });

  it("explains a version conflict as a change, not as a failure to retry through", async () => {
    client.GET.mockResolvedValue(ok(group({ status: "MATCHING", version: 4 })));
    client.POST.mockResolvedValue(refusal("booking_group_version_conflict"));

    renderDetail();
    fireEvent.click(await screen.findByRole("button", { name: /cancel booking/i }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Booked by mistake" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /cancel booking/i }));

    await waitFor(() =>
      expect(screen.getAllByRole("alert")[0]).toHaveTextContent(/changed while you were deciding/i),
    );
    expect(client.POST).toHaveBeenCalledTimes(1);
  });

  it("offers no cancellation once the booking is finished", async () => {
    client.GET.mockResolvedValue(ok(group({ status: "CANCELLED", recovery_action: "NONE" })));
    // The page says nothing was charged only once the server has confirmed no refund is due.
    refunds = tracking({ summary: refundSummary(noRefundDue("fu-1")) });

    renderDetail();
    await screen.findByText(/this booking was cancelled/i);

    expect(screen.queryByRole("button", { name: /cancel booking/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /refresh now/i })).not.toBeInTheDocument();
  });

  it("removes cancellation but keeps refresh once the partner is on the way", async () => {
    client.GET.mockResolvedValue(
      ok(
        group({
          status: "MATCHING",
          units: [
            unit({ id: "fu-1", position: 0, status: "BOOKED", booking_status: "EN_ROUTE" }),
          ],
        }),
      ),
    );

    renderDetail();
    // The visit is still moving, so the customer may want it now rather than at the next poll.
    expect(await screen.findByRole("button", { name: /refresh now/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cancel booking/i })).not.toBeInTheDocument();
  });
});

/** The customer's own read of one visit, at the given status. */
function customerVisit(status: import("@vsolve/api-client").Schemas["BookingStatusEnum"]) {
  return {
    id: "booking-1",
    fulfilment_unit_id: "fu-1",
    status,
    version: 3,
    scheduled_start: "2026-09-01T03:00:00.000Z",
    estimated_duration_minutes: 45,
    partner_display_name: "Blockage Pro",
    en_route_at: null,
    arrived_at: null,
    late_declared_at: null,
    customer_choice_until: null,
    more_time: { pending: null, arriving_by: null },
    cancelled_at: null,
    cancellation_reason: "",
    work_tasks: [],
    active_amendment: null,
    completion: null,
    cancellation_preview: {
      band_code: "FREE",
      fee_paise: 0,
      fee_waiver: "",
      refund_paise: 22800,
      refund_online_paise: 22800,
      refund_wallet_paise: 0,
      coins_returned: 0,
      coupon_share_paise: 0,
      currency: "INR",
    },
    reschedule_preview: {
      is_available: false,
      unavailable_reason: "",
      earliest_start: "2026-08-09T10:00:00+05:30",
    },
    coins_reward: null,
    server_now: "2026-08-31T15:00:00.000Z",
    partner_phone: null,
  } satisfies import("@vsolve/api-client").Schemas["CustomerBooking"];
}

/** A paid one-visit group whose Booking is at the given status. */
function paidGroupAt(bookingStatus: import("@vsolve/api-client").Schemas["BookingStatusEnum"]) {
  return group({
    status: "BOOKED",
    recovery_action: "NONE",
    order_id: "order-1",
    units: [unit({ status: "BOOKED", booking_id: "booking-1", booking_status: bookingStatus })],
  });
}

describe("work reported done", () => {
  function serve(groupStatus: "COMPLETION_SUBMITTED" | "DISPUTED", visit: unknown) {
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") return Promise.resolve(ok(paidGroupAt(groupStatus)));
      if (path === "/api/v1/bookings/{booking_id}/") return Promise.resolve(ok(visit));
      return Promise.resolve(refusal("not_found", 404));
    });
  }

  it("says Work finished with the server's times, never You're booked, and leads to the answer", async () => {
    serve("COMPLETION_SUBMITTED", {
      ...customerVisit("COMPLETION_SUBMITTED"),
      completion: {
        id: "c-1",
        notes: "",
        safety_damage_declared: false,
        submitted_at: "2026-09-01T09:22:00.000Z",
        responds_by: "2026-09-02T09:22:00.000Z",
        outcomes: [],
        response: null,
      },
    });

    renderDetail();

    expect(await screen.findByRole("heading", { name: /^Work finished at / })).toBeInTheDocument();
    expect(screen.getByText(/Blockage Pro marked the job done\. Auto-confirms /)).toBeInTheDocument();
    expect(screen.queryByText(/you're booked/i)).not.toBeInTheDocument();
    // The chip sits in the service card's header, beside the service name.
    const card = screen.getAllByRole("heading", { name: "Fan installation" }).at(-1)!.closest("div")!.parentElement!;
    expect(within(card).getByText("Check work")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Check Blockage Pro's work & confirm" })).toHaveAttribute(
      "href",
      "/bookings/group-1/visits/booking-1",
    );
  });

  it("never starts the sentence with a blank name", async () => {
    serve("COMPLETION_SUBMITTED", {
      ...customerVisit("COMPLETION_SUBMITTED"),
      partner_display_name: "  ",
      completion: {
        id: "c-1",
        notes: "",
        safety_damage_declared: false,
        submitted_at: "2026-09-01T09:22:00.000Z",
        responds_by: "2026-09-02T09:22:00.000Z",
        outcomes: [],
        response: null,
      },
    });

    renderDetail();

    expect(await screen.findByText(/^Your professional marked the job done\./)).toBeInTheDocument();
  });

  it("says We're looking into it once the customer reported a problem", async () => {
    serve("DISPUTED", customerVisit("DISPUTED"));

    renderDetail();

    expect(await screen.findByRole("heading", { name: "We're looking into it" })).toBeInTheDocument();
    expect(screen.queryByText(/you're booked/i)).not.toBeInTheDocument();
  });
});

describe("a visit that moves while the page is open", () => {
  it("moves the chip on and takes the start code down when the visit read is newer", async () => {
    // The regression: the Partner verified the code, the group read still said
    // ARRIVED, and the customer was left looking at a spent code.
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") {
        return Promise.resolve(ok(paidGroupAt("ARRIVED")));
      }
      if (path === "/api/v1/bookings/{booking_id}/") {
        // Answers after the group read, so it is the newer of the two.
        return new Promise((resolve) => {
          setTimeout(() => resolve(ok(customerVisit("IN_PROGRESS"))), 20);
        });
      }
      return Promise.resolve(refusal("not_found", 404));
    });

    renderDetail();

    expect(await screen.findByText(/read this out to start the work/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText(/read this out to start the work/i)).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Work started")).toBeInTheDocument();
  });

  it("re-reads the group on Refresh now, and the newer group read wins", async () => {
    let groupReads = 0;
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") {
        groupReads += 1;
        return Promise.resolve(ok(paidGroupAt(groupReads === 1 ? "ARRIVED" : "IN_PROGRESS")));
      }
      if (path === "/api/v1/bookings/{booking_id}/") {
        return Promise.resolve(ok(customerVisit("ARRIVED")));
      }
      return Promise.resolve(refusal("not_found", 404));
    });

    renderDetail();
    expect(await screen.findByText(/read this out to start the work/i)).toBeInTheDocument();
    expect(screen.getByText("At your door")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /refresh now/i }));

    await waitFor(() =>
      expect(screen.queryByText(/read this out to start the work/i)).not.toBeInTheDocument(),
    );
    expect(groupReads).toBe(2);
    expect(screen.getByText("Work started")).toBeInTheDocument();
  });

  it("re-reads the visit and the group when the start code is refused", async () => {
    let groupReads = 0;
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") {
        groupReads += 1;
        return Promise.resolve(ok(paidGroupAt("ARRIVED")));
      }
      if (path === "/api/v1/bookings/{booking_id}/") {
        return Promise.resolve(ok(customerVisit("ARRIVED")));
      }
      return Promise.resolve(refusal("not_found", 404));
    });
    client.POST.mockResolvedValue(refusal("booking_version_conflict", 409));

    renderDetail();
    const showCode = await screen.findByRole("button", { name: "Show code" });
    await waitFor(() => expect(showCode).toBeEnabled());

    fireEvent.click(showCode);

    await waitFor(() => expect(groupReads).toBe(2));
    expect(client.POST.mock.calls[0]![1].body).toEqual({ expected_version: 3 });
  });
});

describe("paid booking presentation", () => {
  it("offers reschedule and cancel on the single-visit overview, not a track page", async () => {
    const paidGroup = group({
      status: "BOOKED",
      recovery_action: "NONE",
      order_id: "order-1",
      units: [
        unit({
          status: "BOOKED",
          booking_id: "booking-1",
          booking_status: "CONFIRMED",
        }),
      ],
    });
    const bookedVisit = {
      id: "booking-1",
      fulfilment_unit_id: "fu-1",
      status: "CONFIRMED",
      version: 1,
      scheduled_start: "2026-09-01T03:00:00.000Z",
      estimated_duration_minutes: 45,
      partner_display_name: "Blockage Pro",
      en_route_at: null,
      arrived_at: null,
      late_declared_at: null,
      customer_choice_until: null,
      more_time: { pending: null, arriving_by: null },
      cancelled_at: null,
      cancellation_reason: "",
      work_tasks: [],
      active_amendment: null,
      completion: null,
      cancellation_preview: {
        band_code: "FREE",
        fee_paise: 0,
        fee_waiver: "",
        refund_paise: 22800,
        refund_online_paise: 22800,
        refund_wallet_paise: 0,
        coins_returned: 0,
        coupon_share_paise: 0,
        currency: "INR",
      },
      reschedule_preview: {
        is_available: true,
        unavailable_reason: "",
        earliest_start: "2026-08-09T10:00:00+05:30",
      },
      coins_reward: null,
      server_now: "2026-08-31T15:00:00.000Z",
      partner_phone: null,
    } satisfies import("@vsolve/api-client").Schemas["CustomerBooking"];

    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") return Promise.resolve(ok(paidGroup));
      if (path === "/api/v1/bookings/{booking_id}/") return Promise.resolve(ok(bookedVisit));
      if (path === "/api/v1/bookings/{booking_id}/ratings/") return Promise.resolve(ok(ratingSummary));
      return Promise.resolve(refusal("not_found", 404));
    });

    renderDetail();

    // The visit card is headed by its service, beside the status chip.
    expect(await screen.findAllByRole("heading", { name: "Fan installation" })).not.toHaveLength(0);
    expect(screen.queryByRole("heading", { name: "Your booking" })).not.toBeInTheDocument();
    expect(screen.queryByText("Everything is confirmed.")).not.toBeInTheDocument();
    expect(
      screen.queryByText("This booking is finished, so it will not change again."),
    ).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Reschedule" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel this visit" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /track this visit/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view your receipt/i })).toHaveAttribute(
      "href",
      "/bookings/group-1/receipt",
    );
    expect(screen.queryByRole("heading", { name: "We value your feedback" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Suggestions for you" })).not.toBeInTheDocument();
    expect(screen.getByText("Can I reschedule this visit?")).toBeInTheDocument();
    expect(screen.getByText("How does cancellation & refund work?")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reschedule" }));
    expect(await screen.findByText("Reschedule this visit")).toBeInTheDocument();
  });

  it("does not offer reschedule as a suggestion on a cancelled one-visit booking", async () => {
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") {
        return Promise.resolve(
          ok(
            group({
              status: "CANCELLED",
              recovery_action: "NONE",
              order_id: "order-1",
              units: [
                unit({
                  status: "CANCELLED",
                  booking_id: "booking-1",
                  booking_status: "CANCELLED",
                }),
              ],
            }),
          ),
        );
      }
      return Promise.resolve(refusal("not_found", 404));
    });

    renderDetail();

    expect(await screen.findByRole("heading", { name: "Booking cancelled" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Suggestions for you" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "We value your feedback" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Need to reschedule/i })).not.toBeInTheDocument();
    // It was paid for, so "nothing has been charged" would be false; the receipt says what was.
    expect(screen.queryByText(/nothing has been charged/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view your receipt/i })).toBeInTheDocument();
  });

  it("opens the feedback dialog on a completed one-visit booking that can be rated", async () => {
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") {
        return Promise.resolve(
          ok(
            group({
              status: "COMPLETED",
              recovery_action: "NONE",
              order_id: "order-1",
              units: [
                unit({
                  status: "COMPLETED",
                  booking_id: "booking-1",
                  booking_status: "COMPLETED",
                }),
              ],
            }),
          ),
        );
      }
      if (path === "/api/v1/bookings/{booking_id}/ratings/") {
        return Promise.resolve(ok({ ...ratingSummary, can_rate: true }));
      }
      if (path === "/api/v1/bookings/{booking_id}/platform-feedback/") {
        return Promise.resolve(ok({ ...feedbackSummary, can_submit: false }));
      }
      return Promise.resolve(refusal("not_found", 404));
    });

    renderDetail();

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /how was blockage pro/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view your receipt/i })).toHaveAttribute(
      "href",
      "/bookings/group-1/receipt",
    );
    expect(screen.queryByRole("heading", { name: "Suggestions for you" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Need to reschedule/i })).not.toBeInTheDocument();
  });

  it("opens the matching visit from each multi-visit card", async () => {
    const detail = ok(
        group({
          status: "BOOKED",
          recovery_action: "NONE",
          order_id: "order-1",
          payment_summary: paidSummary(),
          units: [
            unit({
              id: "fu-1",
              position: 0,
              status: "BOOKED",
              booking_id: "booking-1",
              booking_status: "CONFIRMED",
            }),
            unit({
              id: "fu-2",
              position: 1,
              status: "BOOKED",
              booking_id: "booking-2",
              booking_status: "CONFIRMED",
              lines: [unitLine({ id: "ul-2", label: "Geyser repair" })],
            }),
          ],
        }),
      );
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") return Promise.resolve(detail);
      if (path === "/api/v1/bookings/{booking_id}/") return Promise.resolve(ok(customerVisit("CONFIRMED")));
      return Promise.resolve(refusal("not_found", 404));
    });

    renderDetail();

    expect(
      await screen.findByRole("heading", { level: 1, name: "Fan installation + 1 more" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Your booking" })).not.toBeInTheDocument();
    expect(screen.queryByText("Everything is confirmed.")).not.toBeInTheDocument();
    expect(screen.getByText("Visit 1 of 2")).toBeInTheDocument();
    expect(screen.getByText("Visit 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Payment summary" })).toBeInTheDocument();
    expect(screen.getByText("Bill total")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view your receipt/i })).toHaveAttribute(
      "href",
      "/bookings/group-1/receipt",
    );
    const details = screen.getAllByRole("link", { name: "Visit details" });
    expect(details[0]).toHaveAttribute("href", "/bookings/group-1/visits/booking-1");
    expect(details[1]).toHaveAttribute("href", "/bookings/group-1/visits/booking-2");
    expect(screen.queryByRole("link", { name: /track this visit/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Suggestions for you" })).not.toBeInTheDocument();
    expect(screen.queryByText("Can I reschedule this visit?")).not.toBeInTheDocument();
  });
});

describe("the refund of a cancelled booking", () => {
  const cancelled = (id: string) =>
    unit({ id, status: "CANCELLED", booking_id: `booking-${id}`, booking_status: "CANCELLED" });
  const booked = (id: string) =>
    unit({ id, status: "BOOKED", booking_id: `booking-${id}`, booking_status: "CONFIRMED" });

  function serve(booking: ReturnType<typeof group>) {
    client.GET.mockImplementation((path: string) =>
      Promise.resolve(path === "/api/v1/booking-groups/{group_id}/" ? ok(booking) : refusal("not_found", 404)),
    );
  }

  it("shows the refund by itself, and Paid is gone", async () => {
    serve(group({ status: "CANCELLED", recovery_action: "NONE", order_id: "order-1", units: [cancelled("fu-1")] }));
    refunds = tracking({ summary: refundSummary(refundDetail()) });

    renderDetail();

    const card = await screen.findByRole("region", { name: "Refund" });
    expect(within(card).getByText("Refund in progress")).toBeInTheDocument();
    expect(within(card).getByText("Usually takes 5–7 working days.")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Refresh" })).toBeInTheDocument();
    expect(screen.queryByText("✓ Paid")).not.toBeInTheDocument();
  });

  it("does not say Paid while the refund is still being read", async () => {
    serve(group({ status: "CANCELLED", recovery_action: "NONE", order_id: "order-1", units: [cancelled("fu-1")] }));
    refunds = tracking({ isPending: true });

    renderDetail();

    expect(await screen.findByRole("heading", { name: "Booking cancelled" })).toBeInTheDocument();
    expect(screen.queryByText("✓ Paid")).not.toBeInTheDocument();
  });

  it("offers a retry when the refund cannot be read", async () => {
    serve(group({ status: "CANCELLED", recovery_action: "NONE", order_id: "order-1", units: [cancelled("fu-1")] }));
    const refetch = vi.fn(() => Promise.resolve());
    refunds = tracking({ isError: true, refetch });

    renderDetail();

    expect(await screen.findByText("We could not load your refund details")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalled();
  });

  it("names the cancelled visit and leaves the other one Paid", async () => {
    serve(
      group({
        status: "BOOKED",
        recovery_action: "NONE",
        order_id: "order-1",
        units: [cancelled("fu-1"), booked("fu-2")],
      }),
    );
    refunds = tracking({ summary: refundSummary(refundDetail(), noRefundDue("fu-2")) });

    renderDetail();

    const card = await screen.findByRole("region", { name: "Refund" });
    expect(within(card).getByText(/^Visit 1 · /)).toBeInTheDocument();
    expect(within(card).queryByText(/^Visit 2 · /)).not.toBeInTheDocument();
    expect(screen.getAllByText("✓ Paid")).toHaveLength(1);
  });
});

describe("an unpaid booking that ended offers to book it again", () => {
  /** The booking read and the cart read answer separately. */
  function serve(booking: ReturnType<typeof group>, cartItems: { id: string }[]) {
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/booking-groups/{group_id}/") return Promise.resolve(ok(booking));
      if (path === "/api/v1/cart/") return Promise.resolve(ok({ version: 3, items: cartItems }));
      return Promise.resolve(refusal("not_found", 404));
    });
  }

  it("with its services still in the cart: Pick a new time, to checkout", async () => {
    serve(group({ status: "EXPIRED", recovery_action: "NONE" }), [{ id: "line-1" }]);

    renderDetail();

    expect(await screen.findByRole("link", { name: "Pick a new time" })).toHaveAttribute(
      "href",
      "/checkout",
    );
    expect(screen.getByText("Same service and address. Nothing is charged until you confirm.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Browse services" })).not.toBeInTheDocument();
    // "Reschedule" moves a paid visit, with its own fees; this booking was never booked.
    expect(screen.queryByText(/reschedule/i)).not.toBeInTheDocument();
  });

  it("with the cart emptied since: Browse services", async () => {
    serve(group({ status: "FAILED", recovery_action: "NONE" }), []);

    renderDetail();

    expect(await screen.findByRole("link", { name: "Browse services" })).toHaveAttribute(
      "href",
      "/catalog",
    );
    expect(screen.queryByRole("link", { name: "Pick a new time" })).not.toBeInTheDocument();
  });
});

describe("failures", () => {
  it("offers a retry when the group cannot be read", async () => {
    // A 404 rather than a 500 on purpose: the hook deliberately *does* retry a
    // 5xx with backoff, so asserting against one would be timing the retry
    // policy instead of the boundary this test is about.
    client.GET.mockResolvedValue(refusal("not_found", 404));

    renderDetail();

    expect(await screen.findByText(/could not load this booking/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
    expect(client.GET).toHaveBeenCalledTimes(1);
  });
});
