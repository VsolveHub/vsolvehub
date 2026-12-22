"use client";

/**
 * The browser (system) notification for an enquiry offer, shown only while the tab is in the
 * background. In the foreground the pop-up itself is the alert. Permission is asked elsewhere,
 * from a user click (`prepareBookingAlertsFromGesture`); this never asks, so a refusal stays quiet.
 *
 * The text is the website's own catalog copy: no customer name, phone or address.
 * Clicking it brings the tab forward, where the pop-up is already waiting in the deck.
 */
export function showEnquiryOfferBrowserNotification(input: {
  readonly tag: string;
  readonly title: string;
  readonly body: string;
}): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (!document.hidden) return false;
  if (!("Notification" in window) || Notification.permission !== "granted") return false;

  try {
    const notification = new Notification(input.title, {
      body: input.body,
      tag: input.tag,
      requireInteraction: true,
      silent: false,
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
    return true;
  } catch {
    /* blocked in this context */
    return false;
  }
}
