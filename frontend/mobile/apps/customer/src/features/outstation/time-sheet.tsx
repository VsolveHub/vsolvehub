import type { Schemas } from "@vsolve/api-client";
import { Field, Select } from "@vsolve/mobile-ui";
import { Zap } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { Chips } from "@/features/self-drive/kit";
import { MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";

import { DateStrip } from "./date-parts";
import { Heading, Note, Segments, useOpenings } from "./kit";
import {
  PRIVATE_RETURN_DAYS,
  aheadText,
  atMinutes,
  clock,
  dayOf,
  daysBetween,
  keepTime,
  leaveLimits,
  longDay,
  minutesOf,
  returnLimits,
  timesOn,
  type TimeLimits,
} from "./model";
import { setLeave, useOutstation } from "./store";

/** Early, morning, afternoon and evening: 6:30 AM, 8 AM, 4 PM, 7:30 PM. */
const QUICK = [390, 480, 960, 1170];

export type TimeSheetFor = "leave" | "return";

const clockOf = (minutes: number) => clock(atMinutes("2027-01-01", minutes));

/** C29. When a private trip leaves (now, or later), and when it comes back. */
export function TimeSheet({
  kind,
  ahead,
  onClose,
}: {
  kind: TimeSheetFor | null;
  /** How early a trip can be booked, from the server; undefined until it is known. */
  ahead: Schemas["BookAhead"] | undefined;
  onClose: () => void;
}) {
  const [shown, setShown] = useState<TimeSheetFor>("leave");
  if (kind && kind !== shown) setShown(kind);
  const openings = useOpenings(kind !== null);
  return <Choice key={`${shown}-${openings}`} kind={shown} open={kind !== null} ahead={ahead} onClose={onClose} />;
}

function Choice({
  kind,
  open,
  ahead,
  onClose,
}: {
  kind: TimeSheetFor;
  open: boolean;
  ahead: Schemas["BookAhead"] | undefined;
  onClose: () => void;
}) {
  const { leaveAt, returnAt, set } = useOutstation();
  // The limits stand still while the sheet is open, so a chosen time never slips away.
  const [opened] = useState(() => Date.now());
  const leaving = kind === "leave";
  const limits: TimeLimits | null = leaving
    ? ahead
      ? leaveLimits(opened, ahead)
      : null
    : returnLimits(leaveAt ?? opened);
  const [now, setNow] = useState(leaving && leaveAt === null);
  const [at, setAt] = useState<Date | null>(() => {
    if (!limits) return null;
    const saved = leaving ? leaveAt : returnAt;
    if (saved !== null && saved >= limits.from && saved <= limits.to) return new Date(saved);
    // Coming back: the same time the next day, when there is no better guess.
    const wanted = leaving ? limits.from : (leaveAt ?? opened) + 86_400_000;
    return keepTime(dayOf(wanted), minutesOf(wanted), limits);
  });

  const confirm = () => {
    if (leaving) setLeave(now ? null : (at?.getTime() ?? null));
    else set({ returnAt: at?.getTime() ?? null });
    onClose();
  };
  const days = limits
    ? daysBetween(dayOf(limits.from), dayOf(limits.to)).filter((day) => timesOn(day, limits).length > 0)
    : [];
  const day = at ? dayOf(at) : null;
  const times = day && limits ? timesOn(day, limits) : [];
  const chosen = at ? minutesOf(at) : null;
  const chooseDay = (next: string) => at && limits && setAt(keepTime(next, minutesOf(at), limits));
  const quick = QUICK.filter((minutes) => times.includes(minutes));

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={leaving ? "Leave time" : "Return time"}
      footer={
        <MainButton disabled={!now && !at} onPress={confirm}>
          Confirm time
        </MainButton>
      }
    >
    <View className="gap-4 pb-3">
      {leaving ? (
        <Segments
          label="When to leave"
          options={[
            { value: "now", label: "Leave now" },
            { value: "later", label: "Later" },
          ]}
          chosen={now ? "now" : "later"}
          onChoose={(value) => setNow(value === "now")}
        />
      ) : null}
      {now ? (
        <Note icon={Zap}>We’ll look for a captain as soon as you book.</Note>
      ) : !limits || !at || !days.length ? (
        <Note tone="warning">Later times aren’t available right now. You can leave now.</Note>
      ) : (
        <>
          <DateStrip day={dayOf(at)} first={days[0]!} last={days.at(-1)!} onChoose={chooseDay} />
          <Field label={leaving ? "Travel date" : "Return date"} showOptional={false}>
            <Select
              value={dayOf(at)}
              options={days.map((each) => ({ value: each, label: longDay(each) }))}
              onChange={(event) => chooseDay(event.target.value)}
            />
          </Field>
          <Heading>Choose a time</Heading>
          {quick.length ? (
            <Chips
              label="Popular times"
              equal
              options={quick.map((minutes) => ({ value: String(minutes), label: clockOf(minutes) }))}
              chosen={quick.includes(chosen ?? -1) ? String(chosen) : null}
              onChoose={(value) => day && setAt(atMinutes(day, Number(value)))}
            />
          ) : null}
          <Field label={leaving ? "Departure time" : "Return time"} showOptional={false}>
            <Select
              value={String(chosen)}
              options={times.map((minutes) => ({ value: String(minutes), label: clockOf(minutes) }))}
              onChange={(event) => day && setAt(atMinutes(day, Number(event.target.value)))}
            />
          </Field>
          <Note>
            {leaving && ahead
              ? `Book from ${aheadText(ahead)} ahead. We find your captain shortly before you leave. Free to cancel until then.`
              : `Return within ${PRIVATE_RETURN_DAYS} days of leaving.`}
          </Note>
        </>
      )}
    </View>
    </Sheet>
  );
}
