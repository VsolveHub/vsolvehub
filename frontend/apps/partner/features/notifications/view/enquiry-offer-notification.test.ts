// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { showEnquiryOfferBrowserNotification } from "./enquiry-offer-notification";

const input = { tag: "vsolve-enquiry-offer-1", title: "New visit offer", body: "First to take it gets it." };

describe("showEnquiryOfferBrowserNotification", () => {
  const original = globalThis.Notification;
  let created: { title: string; options: NotificationOptions; onclick: (() => void) | null; close: () => void }[];
  let hidden = true;

  beforeEach(() => {
    created = [];
    hidden = true;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    const Fake = vi.fn(function (this: Record<string, unknown>, title: string, options: NotificationOptions) {
      this.title = title;
      this.options = options;
      this.onclick = null;
      this.close = vi.fn();
      created.push(this as never);
    });
    (Fake as unknown as { permission: string }).permission = "granted";
    globalThis.Notification = Fake as unknown as typeof Notification;
  });

  afterEach(() => {
    globalThis.Notification = original;
  });

  it("notifies when the tab is in the background, with catalog text only", () => {
    expect(showEnquiryOfferBrowserNotification(input)).toBe(true);
    expect(created).toHaveLength(1);
    expect(created[0]!.title).toBe("New visit offer");
    expect(created[0]!.options.body).toBe("First to take it gets it.");
    expect(created[0]!.options.tag).toBe(input.tag);
  });

  it("stays quiet while the tab is in the foreground (the pop-up is the alert)", () => {
    hidden = false;
    expect(showEnquiryOfferBrowserNotification(input)).toBe(false);
    expect(created).toHaveLength(0);
  });

  it("stays quiet when permission was not granted", () => {
    (globalThis.Notification as unknown as { permission: string }).permission = "default";
    expect(showEnquiryOfferBrowserNotification(input)).toBe(false);
    expect(created).toHaveLength(0);
  });

  it("clicking it focuses the tab and closes the notification", () => {
    const focus = vi.spyOn(window, "focus").mockImplementation(() => undefined);
    showEnquiryOfferBrowserNotification(input);
    created[0]!.onclick?.();
    expect(focus).toHaveBeenCalled();
    expect(created[0]!.close).toHaveBeenCalled();
  });
});
