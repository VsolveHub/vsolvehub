import { fireEvent, render, screen } from "@testing-library/react";
import { ToastProvider } from "@vsolve/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { withI18n } from "@/i18n/test-utils";

import type { WorkItem } from "../model/work-item";

/**
 * One tap on the Home card takes the job (owner report, 2 December 2026).
 *
 * The card used to be one big link: "Take this job" opened the offer list, where the Partner had
 * to press "Take this job" again while the offer clock ran.
 */

const mutate = vi.fn();
const push = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/features/offers/queries", () => ({
  useOfferCommand: () => ({ mutate, isPending: false, isError: false, error: null }),
}));
vi.mock("@/features/offers/view/offer-inbox", () => ({ describeOfferFailure: () => null }));

const { WorkCard } = await import("./work-home");

function directOffer(overrides: Partial<WorkItem> = {}): WorkItem {
  return {
    kind: "offer",
    key: "direct-offer:o-1",
    href: "/work/offers",
    directOfferId: "o-1",
    amountPaise: 20_778,
    amountLabel: "Est. payout",
    urgency: "live",
    respondsBy: null,
    whenIso: "2026-12-02T07:35:00Z",
    whenIsDay: false,
    durationMinutes: 60,
    areaLabel: "Hyderabad 500032",
    title: "Cupboard / Hinge Repair",
    stateLabel: "Offer",
    accessibleName: "Cupboard / Hinge Repair",
    ...overrides,
  } as WorkItem;
}

function renderCard(item: WorkItem) {
  return render(withI18n(<ToastProvider><WorkCard item={item} /></ToastProvider>));
}

describe("a visit offer on Home", () => {
  beforeEach(() => {
    mutate.mockReset();
    push.mockReset();
  });

  it("is taken with one tap, by the same accept command the offer list sends", () => {
    renderCard(directOffer());

    fireEvent.click(screen.getByRole("button", { name: /Take this job/ }));

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]?.[0]).toEqual({ offerId: "o-1", action: "accept" });
    expect(push).not.toHaveBeenCalled();
  });

  it("opens the job itself once the accept says which job it became", () => {
    renderCard(directOffer());
    fireEvent.click(screen.getByRole("button", { name: /Take this job/ }));

    const options = mutate.mock.calls[0]?.[1] as { onSuccess: (offer: { booking_id: string | null }) => void };
    options.onSuccess({ booking_id: "b-9" });

    expect(push).toHaveBeenCalledWith("/work/jobs/b-9");
  });

  it("can be turned down from the card too", () => {
    renderCard(directOffer());

    fireEvent.click(screen.getByRole("button", { name: "Not for me" }));

    expect(mutate.mock.calls[0]?.[0]).toEqual({ offerId: "o-1", action: "decline" });
  });

  it("leaves a crew offer as a link: it commits a crew for days and keeps its confirmation", () => {
    renderCard(directOffer({ directOfferId: undefined, href: "/work/offers/inv-1" }));

    expect(screen.queryByRole("button", { name: /Take this job/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Cupboard/ })).toHaveAttribute("href", "/work/offers/inv-1");
  });
});
