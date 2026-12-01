import { fireEvent, render } from "@testing-library/react-native";
import { Linking } from "react-native";

import type { RateTermsView } from "../adapters";
import { isFullScreenCrewPhase } from "./crew-dispatch-panel";
import { MatchingScreen } from "./matching-screen";
import { NoCrewScreen } from "./no-crew-screen";

/**
 * The two crew moments the phone draws as whole screens — waiting for a supervisor, and nobody
 * free at the rate — each with the website's words and one clear set of controls.
 */

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const TERMS: RateTermsView = {
  headcount: 2,
  days: 1,
  dayRateLabel: "₹900",
  totalLabel: "₹1,850",
  leadReceiptLabel: "₹1,800",
  leadDayReceiptLabel: "₹1,800",
  bookingFeeLabel: "₹50",
  standardDayHours: 8,
  overtimeHourlyLabel: null,
  inclusions: [],
  addOns: [],
};

test("waiting, crew found and nobody free take the whole screen", () => {
  expect(isFullScreenCrewPhase("matching")).toBe(true);
  expect(isFullScreenCrewPhase("offer_held")).toBe(true);
  expect(isFullScreenCrewPhase("exhausted")).toBe(true);
  expect(isFullScreenCrewPhase("confirmed")).toBe(false);
  expect(isFullScreenCrewPhase("unbooked")).toBe(false);
  expect(isFullScreenCrewPhase(null)).toBe(false);
});

test("the waiting screen says who has the offer and that nothing is charged", async () => {
  const onCancel = jest.fn();
  const screen = await render(
    <MatchingScreen
      serviceName="Event staff"
      cascade={{ offersOut: 2, hasOffersOut: true } as never}
      terms={TERMS}
      crewLine="2 people · 1 day"
      onBack={jest.fn()}
      onCancel={onCancel}
    />,
  );

  expect(screen.getByText("Finding your crew")).toBeTruthy();
  expect(screen.getByText("2 supervisors nearby have this. First to accept gets it.")).toBeTruthy();
  expect(screen.getByText("₹0 charged so far")).toBeTruthy();

  await fireEvent.press(screen.getByText("Cancel request"));
  expect(onCancel).toHaveBeenCalledTimes(1);
});

test("nobody free offers a wider search, talking to us, or cancelling", async () => {
  // Owner, 1 Dec 2026: "Get quotes instead" led nowhere for a crew (partners have no crew quote
  // form), so the middle choice is a person, told which request this is.
  const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  const onSearchWider = jest.fn();
  const onCancel = jest.fn();
  const screen = await render(
    <NoCrewScreen
      serviceName="Event staff"
      onBack={jest.fn()}
      onSearchWider={onSearchWider}
      talkToUsMessage="Hi V Solve Hub, no one was free for my request: Event staff (req-1)."
      onCancel={onCancel}
      isPending={false}
    />,
  );

  expect(screen.getByText("No one free at this rate")).toBeTruthy();
  expect(screen.getByText("Nothing charged.")).toBeTruthy();
  expect(screen.queryByText("Get quotes instead")).toBeNull();

  await fireEvent.press(screen.getByText("Search wider (same rate)"));
  await fireEvent.press(screen.getByText("Talk to us"));
  await fireEvent.press(screen.getByText("Cancel"));

  expect(onSearchWider).toHaveBeenCalledTimes(1);
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(openURL).toHaveBeenCalledTimes(1);
  const url = decodeURIComponent(String(openURL.mock.calls[0]?.[0]));
  expect(url).toContain("https://wa.me/");
  expect(url).toContain("Event staff (req-1)");
  openURL.mockRestore();
});
