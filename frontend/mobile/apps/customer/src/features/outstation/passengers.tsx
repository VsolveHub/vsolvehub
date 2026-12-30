// C10: who is travelling, before the seats are asked for.
import { COLOR_TOKENS, ErrorAnchor, Field, Input, Select, Text, useScrollToError } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { ArrowRight, KeyRound, Users } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { CustomerLoginSheet } from "@/features/session/customer-login-sheet";
import { MainButton } from "@/features/pickup-drop";

import { useReserve, useSharedRide, useSignedIn } from "./api";
import {
  Between,
  CheckRow,
  Counter,
  Heading,
  Note,
  Page,
  PageState,
  Panel,
  Small,
  StepBar,
} from "./kit";
import {
  LUGGAGE,
  count,
  mobileDigits,
  passengerProblems,
  seatsText,
  type PassengerDraft,
  type SharedRideView,
} from "./model";
import { bookingPath, ridePath } from "./routes";
import { groupFor, useOutstation } from "./store";

const AGES = [
  { value: "adult", label: "Adult · 18 or over" },
  { value: "child", label: "Child · under 18" },
] as const;

function PassengerCard({
  at,
  person,
  womenOnly,
  largeBags,
  nameProblem,
  womanProblem,
  onChange,
}: {
  at: number;
  person: PassengerDraft;
  womenOnly: boolean;
  largeBags: boolean;
  nameProblem?: string;
  womanProblem?: string;
  onChange: (change: Partial<PassengerDraft>) => void;
}) {
  const bags = LUGGAGE.filter((bag) => largeBags || bag.value !== "LARGE");
  return (
    <Panel>
      <Heading>{`Passenger ${at + 1}`}</Heading>
      <Field label="Full name" showOptional={false} error={nameProblem}>
        <Input
          value={person.name}
          autoCapitalize="words"
          maxLength={80}
          placeholder="First and last name"
          onChangeText={(name: string) => onChange({ name })}
        />
      </Field>
      <Field label="Age" showOptional={false}>
        <Select
          options={AGES}
          value={person.isChild ? "child" : "adult"}
          onChange={(event) => onChange({ isChild: event.target.value === "child" })}
        />
      </Field>
      <Field label="Luggage" showOptional={false}>
        <Select
          options={bags}
          value={bags.some((bag) => bag.value === person.luggage) ? person.luggage : "CABIN"}
          onChange={(event) => onChange({ luggage: event.target.value as PassengerDraft["luggage"] })}
        />
      </Field>
      {womenOnly ? (
        <CheckRow
          label="This passenger is a woman or girl"
          on={person.isWoman}
          onChange={(isWoman) => onChange({ isWoman })}
          problem={womanProblem}
        />
      ) : null}
    </Panel>
  );
}

function Form({ ride, from, to }: { ride: SharedRideView; from: string; to: string }) {
  const router = useRouter();
  const { seats, group, set } = useOutstation();
  const taken = Math.min(seats, Math.max(1, ride.seats_left));
  const draft = groupFor(ride.ride_id, taken, group);
  const reserve = useReserve();
  const errorScroll = useScrollToError();
  const [tried, setTried] = useState(false);

  const change = (next: Partial<typeof draft>) => set({ group: { ...draft, ...next } });
  const changePerson = (at: number, next: Partial<PassengerDraft>) =>
    change({ people: draft.people.map((person, index) => (index === at ? { ...person, ...next } : person)) });

  const problems = passengerProblems(draft.people, {
    womenOnly: ride.women_only,
    forSomeoneElse: draft.forSomeoneElse,
    phone: draft.phone,
  });
  const childCount = draft.people.filter((person) => person.isChild).length;

  const submit = () => {
    setTried(true);
    if (problems.any) {
      errorScroll.showFirstError();
      return;
    }
    reserve.mutate(
      {
        ride_id: ride.ride_id,
        from_stop_id: ride.start.id,
        to_stop_id: ride.end.id,
        seat_price_paise: ride.seat_price_paise,
        passengers: draft.people.map((person) => ({
          name: person.name.trim(),
          is_child: person.isChild,
          luggage: !ride.large_bags && person.luggage === "LARGE" ? "CABIN" : person.luggage,
        })),
        women_confirmed: ride.women_only && draft.people.every((person) => person.isWoman),
        traveller_phone: draft.forSomeoneElse ? (mobileDigits(draft.phone) ?? "") : "",
      },
      {
        onSuccess: (booking) => {
          // Instant seats are paid for now; a request waits for the driver.
          router.replace(bookingPath(booking.id, booking.status === "TO_PAY" ? "pay" : undefined) as never);
        },
      },
    );
  };

  const label = ride.instant ? "Review booking" : "Request seats";
  return (
    <Page
      title="Passenger details"
      backTo={ridePath({ rideId: ride.ride_id, from, to })}
      errorScroll={errorScroll}
      footer={
        <MainButton
          loading={reserve.isPending}
          loadingLabel="Holding your seats"
          icon={<ArrowRight size={18} color={COLOR_TOKENS.actionText} />}
          onPress={submit}
        >
          {label}
        </MainButton>
      }
    >
      <StepBar step={1} of={2} />
      {reserve.isError ? <Note tone="danger">{describeError(reserve.error, "mutation").message}</Note> : null}
      <Panel>
        <Between>
          <View className="min-w-0 flex-1">
            <Text className="text-base font-bold text-text">Seats</Text>
            <Small>{`${seatsText(ride.seats_left)} available`}</Small>
          </View>
          <Counter label="seats" value={taken} max={ride.seats_left} onChange={(value) => set({ seats: value })} />
        </Between>
      </Panel>
      {ride.women_only ? (
        <Note icon={Users}>This ride is for women only.</Note>
      ) : null}
      {draft.people.map((person, at) => (
        <PassengerCard
          key={at}
          at={at}
          person={person}
          womenOnly={ride.women_only}
          largeBags={ride.large_bags}
          nameProblem={tried ? problems.names[at] || undefined : undefined}
          womanProblem={tried ? problems.women[at] || undefined : undefined}
          onChange={(next) => changePerson(at, next)}
        />
      ))}
      <Panel>
        <CheckRow
          label="I’m booking for someone else"
          on={draft.forSomeoneElse}
          onChange={(forSomeoneElse) => change({ forSomeoneElse })}
        />
        {draft.forSomeoneElse ? (
          <>
            <Field label="Traveller’s phone" showOptional={false} error={tried ? problems.phone || undefined : undefined}>
              <Input
                value={draft.phone}
                keyboardType="phone-pad"
                maxLength={14}
                placeholder="10-digit mobile number"
                onChangeText={(phone: string) => change({ phone })}
              />
            </Field>
            <Small>Support can call them about this trip.</Small>
          </>
        ) : null}
      </Panel>
      {taken > 1 ? (
        <Note icon={KeyRound}>One boarding PIN covers everyone in this booking. Arrive together.</Note>
      ) : null}
      {problems.adult ? (
        <ErrorAnchor>
          <Note tone="danger" icon={Users}>
            {problems.adult}
          </Note>
        </ErrorAnchor>
      ) : childCount ? (
        <Note icon={Users}>
          {`Each child needs their own seat. Bring a child seat if they use one (${count(childCount, "child", "children")}).`}
        </Note>
      ) : null}
      <Note icon={Users}>Under-18s travel only with an adult.</Note>
    </Page>
  );
}

export function PassengersScreen({ rideId, from, to }: { rideId: string; from: string; to: string }) {
  const signedIn = useSignedIn();
  const ride = useSharedRide(rideId, from, to);
  const router = useRouter();
  const back = ridePath({ rideId, from, to });
  const [loginOpen, setLoginOpen] = useState(!signedIn);

  if (!signedIn) {
    return (
      <Page
        title="Passenger details"
        backTo={back}
        footer={
          <MainButton onPress={() => setLoginOpen(true)}>
            Sign in to book
          </MainButton>
        }
      >
        <Note>Sign in to reserve a seat.</Note>
        <CustomerLoginSheet open={loginOpen} onOpenChange={setLoginOpen} />
      </Page>
    );
  }
  if (ride.isPending) return <PageState title="Passenger details" backTo={back} />;
  if (ride.isError) {
    return <PageState title="Passenger details" backTo={back} error={ride.error} onRetry={() => void ride.refetch()} />;
  }
  const mine = ride.data.my_booking_id;
  if (mine || !ride.data.can_book) {
    return (
      <Page
        title="Passenger details"
        backTo={back}
        footer={
          <MainButton onPress={() => router.replace((mine ? bookingPath(mine) : back) as never)}>
            {mine ? "View your booking" : "Back to the ride"}
          </MainButton>
        }
      >
        <Note tone="warning">
          {mine ? "You already have a booking on this ride." : "This ride can’t be booked any more."}
        </Note>
      </Page>
    );
  }
  return <Form ride={ride.data} from={from} to={to} />;
}
