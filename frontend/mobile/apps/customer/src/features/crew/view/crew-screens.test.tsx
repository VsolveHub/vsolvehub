import { fireEvent, render } from "@testing-library/react-native";

import type { RequirementQuestionView } from "@/features/requirement/adapters";

import type { RateDisclosureView } from "../adapters";
import { CrewScreen } from "./crew-composer";
import { JobFormScreen } from "./job-form-screen";
import { OccasionScreen } from "./occasion-screen";
import { RateScreen } from "./rate-screen";
import { WorkPickerScreen } from "./work-picker-screen";

/**
 * The crew booking screens, ported from the website's phone layout: the same headings, steps,
 * button words and gates, drawn with the shared design kit.
 */

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const EVENT_TYPE: RequirementQuestionView = {
  code: "event_type",
  label: "What's the occasion?",
  kind: "choice",
  required: true,
  options: [
    { value: "wedding", label: "Wedding" },
    { value: "corporate", label: "Corporate event" },
  ],
};

const GUESTS: RequirementQuestionView = {
  code: "guest_band",
  label: "How many guests?",
  kind: "choice",
  required: true,
  options: [
    { value: "under-50", label: "Under 50" },
    { value: "200-plus", label: "200 or more" },
  ],
};

const WAITERS: RequirementQuestionView = {
  code: "waiter_count",
  label: "Waiters",
  kind: "number",
  required: false,
  minimum: 0,
  help: "Serving, clearing, refills and buffet counters.",
};

const RATE: RateDisclosureView = {
  headcount: 2,
  days: 1,
  dayRateLabel: "₹900",
  totalLabel: "₹1,800",
  leadReceiptLabel: "₹1,700",
  leadDayReceiptLabel: "₹1,700",
  bookingFeeLabel: "₹50",
  standardDayHours: 8,
  overtimeHourlyLabel: "₹120",
  inclusions: ["Serving and clearing"],
  addOns: [],
};

test("the occasion screen asks first and gates Continue on the answers", async () => {
  const onContinue = jest.fn();
  const view = await render(
    <OccasionScreen
      serviceName="Event staff by the day"
      questions={[EVENT_TYPE, GUESTS]}
      answers={{}}
      onAnswer={jest.fn()}
      onContinue={onContinue}
      onBack={jest.fn()}
    />,
  );

  expect(view.getByText("Book event staff")).toBeTruthy();
  expect(view.getByText("Step 1 of 3")).toBeTruthy();
  expect(view.getByText("Tell us about the event")).toBeTruthy();
  expect(view.getByText("Wedding")).toBeTruthy();
  // The open-ended band is replaced by Custom, as on the website.
  expect(view.queryByText("200 or more")).toBeNull();
  expect(view.getByText("Custom")).toBeTruthy();
  expect(view.getByText("Choosing here creates no request.")).toBeTruthy();

  await fireEvent.press(view.getByText("Tell us about the event to continue"));
  expect(onContinue).not.toHaveBeenCalled();
});

test("the occasion screen offers 'Build the crew' once the event is described", async () => {
  const view = await render(
    <OccasionScreen
      serviceName="Event staff by the day"
      questions={[EVENT_TYPE, GUESTS]}
      answers={{ event_type: "wedding", guest_band: "under-50" }}
      onAnswer={jest.fn()}
      onContinue={jest.fn()}
      onBack={jest.fn()}
    />,
  );
  expect(view.getByText("Build the crew")).toBeTruthy();
});

test("the crew screen shows each role with men and women steppers and the summary", async () => {
  const onRoleGender = jest.fn();
  const view = await render(
    <CrewScreen
      serviceName="Event staff by the day"
      roles={[WAITERS]}
      daysQuestion={null}
      answers={{ waiter_men: 2, waiter_women: 1 }}
      onRoleGender={onRoleGender}
      onDays={jest.fn()}
      suggestion={null}
      suggestionBasis={null}
      onContinue={jest.fn()}
      onBack={jest.fn()}
    />,
  );

  expect(view.getByText("Who do you need?")).toBeTruthy();
  expect(view.getByText("Your crew summary")).toBeTruthy();
  expect(view.getByText("Continue to Date & Venue")).toBeTruthy();
  await fireEvent.press(view.getByLabelText("More men for waiters"));
  expect(onRoleGender).toHaveBeenCalledWith("waiter_count", "men", 3);
});

test("the work picker asks for the work and names the continue action", async () => {
  const question: RequirementQuestionView = {
    code: "work_type",
    label: "What will they be doing?",
    kind: "choice",
    required: true,
    options: [{ value: "site-clearing", label: "Site clearing and debris removal" }],
  };
  const view = await render(
    <WorkPickerScreen
      serviceName="Construction helpers"
      question={question}
      value="site-clearing"
      onSelect={jest.fn()}
      onContinue={jest.fn()}
      onBack={jest.fn()}
    />,
  );
  expect(view.getByText("Choose the work")).toBeTruthy();
  expect(view.getByText("Continue with this work")).toBeTruthy();
});

test("the job form shows the site row and gates 'See the rate'", async () => {
  const onContinue = jest.fn();
  const view = await render(
    <JobFormScreen
      serviceName="Electrician by the day"
      questions={[]}
      answers={{}}
      onAnswer={jest.fn()}
      requestedStart={null}
      onRequestedStart={jest.fn()}
      addressLine="Gopanpalle — 500032"
      onOpenAddress={jest.fn()}
      canContinue={false}
      isSaving={false}
      onContinue={onContinue}
      onBack={jest.fn()}
      selectedWorkLabel={null}
      stepLabel="Step 1 of 2"
    />,
  );
  expect(view.getByText("Book a crew")).toBeTruthy();
  expect(view.getByText("Plan the crew")).toBeTruthy();
  expect(view.getByText("Step 1 of 2")).toBeTruthy();
  expect(view.getByText("Start from")).toBeTruthy();
  expect(view.getByText("Gopanpalle — 500032")).toBeTruthy();
  await fireEvent.press(view.getByText("See the rate"));
  expect(onContinue).not.toHaveBeenCalled();
});

test("the rate screen books for the published fee", async () => {
  const view = await render(
    <RateScreen rate={RATE} onBack={jest.fn()} onBook={jest.fn()} isBooking={false} />,
  );
  expect(view.getByText("Our rate for this")).toBeTruthy();
  // The whole booking, then the fee and the crew's money each day — all from the server.
  expect(view.getByText("Total")).toBeTruthy();
  expect(view.getByText(RATE.totalLabel)).toBeTruthy();
  expect(view.getByText("Booking fee")).toBeTruthy();
  expect(view.queryByText("₹900 a day to the crew")).toBeNull();
  expect(view.getByText("Book — pay ₹50 when accepted")).toBeTruthy();
});
