import { fireEvent, render as renderBare, waitFor } from "@testing-library/react-native";
import { ConfirmProvider } from "@vsolve/mobile-ui";
import { router } from "expo-router";
import type { ReactElement } from "react";

import { OwnerChatScreen, OwnerSafetyScreen } from "./care-screens";
import { clearDraft, copyRide, loadRide, swapEnds, useDraft } from "./draft";
import { plateText } from "./model";
import { OwnerHomeScreen } from "./home-screen";
import { OwnerEarningsScreen, OwnerMeScreen } from "./money-screens";
import { OwnerEditScreen, OwnerPostScreen } from "./post-screen";
import { OwnerRequestScreen, OwnerRequestsScreen } from "./request-screens";
import { OwnerCancelScreen, OwnerRideScreen } from "./ride-screen";
import { OwnerRidesScreen } from "./rides-screen";
import { OwnerTripScreen } from "./trip-screen";

const render = (screen: ReactElement) => renderBare(<ConfirmProvider>{screen}</ConfirmProvider>);

const mockData: Record<string, unknown> = {};
const mockMutate: Record<string, jest.Mock> = {};

jest.mock("./use-trip-position", () => ({
  allowLocation: jest.fn(async () => undefined),
  currentPlace: jest.fn(),
  useTripPosition: jest.fn(() => ({ off: false, retry: jest.fn() })),
}));
jest.mock("./papers", () => ({ useCarPhoto: () => null }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock("@/features/notifications/queries", () => ({
  useUnreadNotificationCount: () => ({ isSuccess: true, data: { unread: 2 } }),
}));
jest.mock("@/features/earnings/queries", () => ({ usePartnerPayoutAccount: () => ({ data: { account_last4: "4821" } }) }));
jest.mock("@/features/session/view/me-home", () => {
  const { Pressable, Text, View } = jest.requireActual("react-native");
  return {
    MeHome: ({ owner }: { owner: { card: ReactElement; rows: ReactElement } }) => <View>{owner.card}{owner.rows}</View>,
    Section: View,
    SettingsRow: ({ title, onPress }: { title: string; onPress: () => void }) => <Pressable onPress={onPress}><Text>{title}</Text></Pressable>,
  };
});
jest.mock("@/features/support/contact", () => ({ openSupportCall: jest.fn(), openSupportWhatsApp: jest.fn() }));
jest.mock("@vsolve/mobile-core", () => ({ PlaceSearch: () => null }));
jest.mock("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"),
  useMutation: () => ({ isPending: false, isError: false, isSuccess: false, mutate: jest.fn() }),
}));
jest.mock("./api", () => {
  const read = (key: string) => ({
    isPending: false,
    isError: false,
    isRefetching: false,
    isFetching: false,
    hasNextPage: false,
    refetch: jest.fn(),
    data: mockData[key],
  });
  const change = (key: string) => () => ({
    isPending: false,
    isError: false,
    isSuccess: false,
    error: null,
    mutate: (mockMutate[key] ??= jest.fn()),
    mutateAsync: (mockMutate[key] ??= jest.fn()),
  });
  return {
    useDriverHome: () => read("home"),
    useDriverRides: (tab: string) => read(tab),
    useDriverRide: () => read("ride"),
    useRequests: () => read("requests"),
    useEarnings: () => read("earnings"),
    useMessages: () => read("messages"),
    usePlan: (body: unknown) => ({ ...read("plan"), data: body ? mockData.plan : undefined }),
    useSendMessage: change("send"),
    useSaveRide: change("save"),
    useCancelRide: change("cancel"),
    useApprove: change("approve"),
    useDecline: change("decline"),
    useSetOff: change("setOff"),
    useArrive: change("arrive"),
    useLeaveStop: change("leave"),
    useCompleteRide: change("complete"),
    useDropOff: change("drop"),
    useBoard: change("board"),
    useNoShow: change("noShow"),
    useRatePassenger: change("rate"),
    fetchDriverRide: jest.fn(),
    fetchLastRide: jest.fn(),
    reportPassenger: jest.fn(),
    raiseDriverSos: jest.fn(),
  };
});

const person = (name: string) => ({ name, photo_url: null, trips: 8, rating: 4.9 });
const stop = (id: string, town: string, position: number, price_paise: number) => ({
  id,
  town,
  position,
  price_paise,
  meeting_point: `${town} bus stand`,
  latitude: 17 + position / 10,
  longitude: 78 + position / 10,
  use: "BOTH",
  planned_at: `2027-01-14T0${position + 1}:00:00Z`,
  arrived_at: null,
  left_at: null,
});
const passenger = (over: object = {}) => ({
  id: "b1",
  person: person("Meena Rao"),
  from_stop_id: "s0",
  to_stop_id: "s1",
  from_town: "Hyderabad",
  to_town: "Suryapet",
  pickup_point: "Hyderabad bus stand",
  drop_point: "Suryapet bus stand",
  seats: 2,
  children: 0,
  seats_left: 3,
  share_paise: 60000,
  status: "BOOKED",
  boarded_seats: null,
  pin_tries_left: 3,
  no_show_from: null,
  unread_messages: 0,
  rated: false,
  payment_failed: false,
  reply_by: null,
  pay_by: null,
  ...over,
});
const ride = (over: object = {}) => ({
  id: "r1",
  code: "SR1",
  status: "OPEN",
  from_town: "Hyderabad",
  to_town: "Vijayawada",
  departs_at: "2027-01-14T01:00:00Z",
  start_opens_at: "2027-01-14T00:00:00Z",
  server_now: "2027-01-14T01:00:00Z",
  stops: [stop("s0", "Hyderabad", 0, 0), stop("s1", "Suryapet", 1, 30000), stop("s2", "Vijayawada", 2, 60000)],
  sections: [
    { from_town: "Hyderabad", to_town: "Suryapet", price_paise: 30000, seats_left: 1 },
    { from_town: "Suryapet", to_town: "Vijayawada", price_paise: 30000, seats_left: 0 },
  ],
  locked_stop_ids: ["s1"],
  passengers: [passenger()],
  requests: [],
  seats_offered: 3,
  is_booked: true,
  can_start: false,
  current_stop: 0,
  next_eta_seconds: 360,
  position: null,
  polyline: "",
  car_name: "Honda City",
  car_colour: "Blue",
  car_registration: "TS09AB1234",
  car_photo_url: null,
  earned_paise: 60000,
  meeting_note: "Gate 2",
  instant: true,
  women_only: false,
  smoking: false,
  large_bags: true,
  pets: false,
  ...over,
});
const row = (over: object = {}) => ({
  id: "r1",
  status: "OPEN",
  from_town: "Hyderabad",
  to_town: "Vijayawada",
  departs_at: "2027-01-14T01:00:00Z",
  car_photo_url: null,
  seats_booked: 2,
  seats_offered: 3,
  requests_waiting: 0,
  can_start: false,
  earned_paise: 60000,
  ...over,
});
const home = (over: object = {}) => ({
  is_approved: true,
  is_suspended: false,
  open: true,
  has_payout_account: true,
  person: person("Arjun Kumar"),
  car: { colour: "Blue", make_model: "Honda City", registration_number: "TS09AB1234", passenger_seats: 4, woman_verified: false },
  papers: [],
  week_earned_paise: 284000,
  rides_done: 12,
  live_ride: null,
  next_ride: row(),
  upcoming_rides: 3,
  requests_waiting: 2,
  waiting_people: 5,
  rules: { reply_minutes: 30, max_stops: 5, wait_minutes: 10, max_delay_minutes: 15, payment_minutes: 5 },
  ...over,
});
const planned = (town: string, price_paise: number) => ({
  town,
  meeting_point: `${town} bus stand`,
  planned_at: "2027-01-14T01:00:00Z",
  price_paise,
  suggested_paise: price_paise,
  maximum_paise: price_paise + 10000,
  detour_m: 0,
  detour_s: 0,
});

beforeEach(() => {
  jest.clearAllMocks();
  clearDraft();
  Object.assign(mockData, {
    home: home(),
    upcoming: [row(), row({ id: "r2", to_town: "Warangal", departs_at: "2027-01-20T01:00:00Z", seats_booked: 0 })],
    past: [row({ id: "r3", status: "COMPLETED" }), row({ id: "r4", status: "CANCELLED" })],
    ride: ride(),
    requests: [],
    earnings: { rides: 2, passengers: 5, earned_paise: 284000, paid_paise: 200000, bars: [{ day: "2027-01-11", earned_paise: 284000 }] },
    messages: { can_send: true, messages: [] },
    plan: {
      departs_at: "2027-01-14T01:00:00Z",
      stops: [planned("Hyderabad", 0), planned("Suryapet", 30000), planned("Vijayawada", 60000)],
      suggestions: [],
      waiting_people: 1,
      clash: "",
      problem: null,
      detour_warning_m: 5000,
    },
  });
});

test("the dashboard shows the week, the next ride, what is waiting and the tabs", async () => {
  const view = await render(<OwnerHomeScreen />);
  for (const text of ["Hello, Arjun", "₹2,840", "Next ride", "2 of 3 booked", "See all 3 rides", "2 booking requests", "Reply within 30 minutes", "5 riders set alerts", "Post a return trip", "Safety & support"]) {
    expect(view.getByText(text)).toBeTruthy();
  }
  expect(view.getAllByRole("tab")).toHaveLength(5);
  await fireEvent.press(view.getByRole("tab", { name: "Requests" }));
  expect(router.replace).toHaveBeenCalledWith("/shared-rides/requests");
});

test("the dashboard with no ride yet invites the first one", async () => {
  mockData.home = home({ next_ride: null, upcoming_rides: 0, rides_done: 0, requests_waiting: 0, waiting_people: 0 });
  const view = await render(<OwnerHomeScreen />);
  expect(view.getByText("Offer your first ride")).toBeTruthy();
  expect(view.queryByText("Post a return trip")).toBeNull();
});

test("somebody not approved yet sees the introduction", async () => {
  mockData.home = home({ is_approved: false });
  const view = await render(<OwnerHomeScreen />);
  expect(view.getByText("Drive your own car")).toBeTruthy();
  await fireEvent.press(view.getByRole("button", { name: "Get started" }));
  expect(router.push).toHaveBeenCalled();
});

test("my rides leads with the next one, and lists the past", async () => {
  const view = await render(<OwnerRidesScreen />);
  expect(view.getByText("Next ride")).toBeTruthy();
  expect(view.getByText("Hyderabad → Warangal")).toBeTruthy();
  await fireEvent.press(view.getByText("Past"));
  expect(view.getByText("Completed · ₹600")).toBeTruthy();
  await fireEvent.press(view.getByText("Cancelled ride"));
  expect(router.push).toHaveBeenCalledWith("/shared-rides/ride/r4/cancel");
});

test("a ride shows its seats and passengers, with edit and cancel", async () => {
  const view = await render(<OwnerRideScreen rideId="r1" published />);
  for (const text of ["Seats by section", "1 free", "Full", "Passenger list", "Edit ride", "Cancel ride"]) {
    expect(view.getByText(text)).toBeTruthy();
  }
  await fireEvent.press(view.getByLabelText("Message Meena Rao"));
  expect(router.push).toHaveBeenCalledWith("/shared-rides/chat/b1?ride=r1");
});

test("cancelling sends the chosen reason", async () => {
  const view = await render(<OwnerCancelScreen rideId="r1" />);
  await fireEvent.press(view.getByText("Plans changed"));
  await fireEvent.press(view.getByText("Confirm cancellation"));
  expect(mockMutate.cancel).toHaveBeenCalledWith("PLANS_CHANGED");
});

test("requests are cards, and a request is approved from its page", async () => {
  const request = passenger({ status: "REQUESTED", ride_id: "r1", children: 1, reply_by: "2099-01-01T00:00:00Z" });
  mockData.requests = [request];
  mockData.ride = ride({ passengers: [], requests: [request] });
  const list = await render(<OwnerRequestsScreen />);
  expect(list.getByText("Reply within 30 minutes.")).toBeTruthy();
  await fireEvent.press(list.getByText("Hyderabad → Suryapet"));
  expect(router.push).toHaveBeenCalled();

  const view = await render(<OwnerRequestScreen rideId="r1" bookingId="b1" />);
  expect(view.getByText("2 seats · 1 adult, 1 child")).toBeTruthy();
  await fireEvent.press(view.getByText("Approve request"));
  expect(mockMutate.approve).toHaveBeenCalledWith("b1");
});

test("a request with too few seats left cannot be approved", async () => {
  mockData.ride = ride({ passengers: [], requests: [passenger({ status: "REQUESTED", seats_left: 1, reply_by: "2099-01-01T00:00:00Z" })] });
  const view = await render(<OwnerRequestScreen rideId="r1" bookingId="b1" />);
  expect(view.queryByText("Approve request")).toBeNull();
  expect(view.getByText("View seats")).toBeTruthy();
});

test("a new ride: the journey, its stops, the fare, then publishing", async () => {
  copyRide(ride() as never);
  useDraft.setState({ departsAt: Date.parse("2027-01-14T01:00:00Z") });
  const view = await render(<OwnerPostScreen />);
  expect(view.getByText("Leaving from")).toBeTruthy();
  expect(view.getByText("1 rider set an alert for this route.")).toBeTruthy();
  await fireEvent.press(view.getByRole("button", { name: "Choose stops" }));
  expect(view.getByText("Fare from Hyderabad")).toBeTruthy();
  await fireEvent.press(view.getByRole("button", { name: "Fare & seats" }));
  expect(view.getByText("Share the trip cost")).toBeTruthy();
  await fireEvent.press(view.getByRole("button", { name: "Review ride" }));
  expect(view.getByText("If fully booked")).toBeTruthy();
  await fireEvent.press(view.getByRole("button", { name: "Publish ride" }));
  expect(mockMutate.save).toHaveBeenCalled();
});

test.each([
  ["a paused account", { is_suspended: true }, "Your account is paused. Open your documents to fix it."],
  ["closed sharing", { open: false }, "Shared rides are not open right now."],
  ["no car", { car: null }, "Add your car before you post a ride."],
])("%s hears it before filling in a ride", async (_name, over, text) => {
  mockData.home = home(over);
  const view = await render(<OwnerPostScreen />);
  expect(view.getByText(text)).toBeTruthy();
  expect(view.queryByText("Leaving from")).toBeNull();
});

test("a paused owner cannot start a ride from their rides or earnings", async () => {
  mockData.home = home({ is_suspended: true });
  mockData.upcoming = [];
  const rides = await render(<OwnerRidesScreen />);
  const buttons = rides.getAllByRole("button", { name: "Post a ride" });
  expect(buttons).toHaveLength(1);
  expect(buttons[0]!.props.accessibilityState).toMatchObject({ disabled: true });

  mockData.earnings = { rides: 0, passengers: 0, earned_paise: 0, paid_paise: 0, bars: [] };
  const earnings = await render(<OwnerEarningsScreen />);
  expect(earnings.queryByRole("button", { name: "Post a ride" })).toBeNull();
});

test("a booked ride keeps its route, prices and booked stops", async () => {
  const view = await render(<OwnerEditScreen rideId="r1" />);
  await waitFor(() => expect(view.getByText("Booked")).toBeTruthy());
  expect(view.getByText("3 booked · can’t go lower")).toBeTruthy();
  expect(view.queryByText("Leaving from")).toBeNull();
  expect(view.queryByLabelText("Remove Suryapet")).toBeNull();
});

test("swapping turns the whole road round", () => {
  loadRide(ride() as never);
  swapEnds();
  const { start, end } = useDraft.getState();
  expect([start?.town, end?.town]).toEqual(["Vijayawada", "Hyderabad"]);
});

test("at the pickup the wait is shown first, then boarding checks the PIN", async () => {
  mockData.ride = ride({ status: "AT_STOP", passengers: [passenger({ no_show_from: "2027-01-14T01:05:00Z" })] });
  const view = await render(<OwnerTripScreen rideId="r1" />);
  for (const text of ["You’ve arrived", "At pickup", "Wait before no-show", "05:00"]) expect(view.getByText(text)).toBeTruthy();
  await fireEvent.press(view.getByRole("button", { name: "Board passengers" }));
  expect(view.getByText("Can’t get the PIN?")).toBeTruthy();
  await fireEvent.changeText(view.getByPlaceholderText("– – – –"), "4821");
  await fireEvent.press(view.getByRole("button", { name: "Verify PIN" }));
  expect(mockMutate.board).toHaveBeenCalledWith({ bookingId: "b1", pin: "4821", seats: 2 }, expect.anything());
});

test("on the road the next stop is named, and at it people get off first", async () => {
  mockData.ride = ride({ status: "ON_ROAD", passengers: [passenger({ status: "ON_BOARD", boarded_seats: 2 })] });
  const road = await render(<OwnerTripScreen rideId="r1" />);
  expect(road.getByText("Stop 1 of 1")).toBeTruthy();
  expect(road.getByText("Arrive at stop")).toBeTruthy();
  await road.unmount();

  mockData.ride = ride({ status: "AT_STOP", current_stop: 1, passengers: [passenger({ status: "ON_BOARD", boarded_seats: 2 })] });
  const view = await render(<OwnerTripScreen rideId="r1" />);
  await fireEvent.press(view.getByText("Drop off"));
  expect(mockMutate.drop).toHaveBeenCalledWith("b1");
});

test("at the last stop everyone is dropped off before the trip is completed", async () => {
  const last = { status: "AT_STOP", current_stop: 2 };
  mockData.ride = ride({ ...last, passengers: [passenger({ to_stop_id: "s2", status: "ON_BOARD", boarded_seats: 2 })] });
  const view = await render(<OwnerTripScreen rideId="r1" />);
  expect(view.getByRole("button", { name: "Complete trip" })).toBeDisabled();
  await fireEvent.press(view.getByText("Drop off"));
  expect(mockMutate.drop).toHaveBeenCalledWith("b1");
  await view.unmount();

  mockData.ride = ride({ ...last, passengers: [passenger({ to_stop_id: "s2", status: "DROPPED" })] });
  const done = await render(<OwnerTripScreen rideId="r1" />);
  await fireEvent.press(done.getByRole("button", { name: "Complete trip" }));
  expect(mockMutate.complete).toHaveBeenCalled();
});

test("the red shield asks once more, and offers 112 away from a trip", async () => {
  mockData.ride = ride({ status: "ON_ROAD", passengers: [passenger({ status: "ON_BOARD" })] });
  const road = await render(<OwnerTripScreen rideId="r1" />);
  await fireEvent.press(road.getByLabelText("Safety and SOS"));
  expect(road.getByRole("button", { name: "Send SOS" })).toBeTruthy();
  expect(road.getAllByText("TS 09 AB 1234")).toHaveLength(2);
  await road.unmount();

  mockData.ride = ride();
  const safety = await render(<OwnerSafetyScreen />);
  await fireEvent.press(safety.getByRole("button", { name: "Emergency SOS" }));
  expect(safety.queryByRole("button", { name: "Send SOS" })).toBeNull();
  expect(safety.getByText("SOS works during a trip. Call 112 if you need help now.")).toBeTruthy();
});

test("the safety centre keeps every button before there is a trip", async () => {
  Object.assign(mockData, { home: home({ next_ride: null }), past: [], ride: undefined });
  const view = await render(<OwnerSafetyScreen />);
  for (const text of ["Emergency SOS", "Call 112", "Share trip", "Call support", "Report a passenger", "Trip details", "No ride posted"]) {
    expect(view.getByText(text)).toBeTruthy();
  }
});

test("a number plate is spaced as on the car", () => {
  expect(["TS09EF3401", "ts 09 ef 3401", "22BH1234AA", "odd"].map(plateText)).toEqual(["TS 09 EF 3401", "TS 09 EF 3401", "22 BH 1234 AA", "odd"]);
});

test("a finished trip rates its passengers together", async () => {
  mockData.ride = ride({ status: "COMPLETED", passengers: [passenger({ status: "DROPPED" })] });
  const view = await render(<OwnerTripScreen rideId="r1" />);
  await fireEvent.press(view.getByText("Save ratings"));
  expect(view.getByText("Choose a star rating first.")).toBeTruthy();
  await fireEvent.press(view.getByLabelText("5 of 5 stars"));
  await fireEvent.press(view.getByText("Save ratings"));
  await waitFor(() => expect(mockMutate.rate).toHaveBeenCalledWith({ bookingId: "b1", stars: 5 }));
});

test("earnings, profile, chat and safety draw what the server sent", async () => {
  const money = await render(<OwnerEarningsScreen />);
  expect(money.getByText("On the way")).toBeTruthy();
  expect(money.getByText("₹840")).toBeTruthy();
  expect(money.getByText("Bank account •••• 4821")).toBeTruthy();
  await money.unmount();

  const me = await render(<OwnerMeScreen />);
  expect(me.getByText("Honda City")).toBeTruthy();
  expect(me.getByText("TS 09 AB 1234")).toBeTruthy();
  expect(me.queryByText("More settings")).toBeNull();
  await fireEvent.press(me.getByText("My documents"));
  expect(router.push).toHaveBeenCalledWith("/shared-rides/documents");
  await fireEvent.press(me.getByText("Private cab captain"));
  expect(me.getByText(/commercial permit and a captain account/)).toBeTruthy();
  await me.unmount();

  const chat = await render(<OwnerChatScreen bookingId="b1" rideId="r1" />);
  expect(chat.getByText("Meena Rao")).toBeTruthy();
  await chat.unmount();

  const safety = await render(<OwnerSafetyScreen rideId="r1" />);
  expect(safety.getByText("Trip details")).toBeTruthy();
  expect(safety.getByText("Report a passenger")).toBeTruthy();
});
