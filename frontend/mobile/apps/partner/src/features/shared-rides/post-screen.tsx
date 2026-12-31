// D7 to D10, posting a ride, and D13, changing one. The server prices and checks every journey.
import { PlaceSearch } from "@vsolve/mobile-core";
import { COLOR_TOKENS, FluidTextInput, PALETTE, Select, Sheet, cn, formatMoney, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { ArrowRight, ArrowUpDown, BellRing, CalendarX, Check, Lock, Pencil, Plus, Route, Trash2 } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Line as Stroke } from "react-native-svg";

import { LineClamp } from "@/features/rides/view/line-clamp";

import { fetchLastRide, useDriverHome, usePlan, useSaveRide, type DriverHome, type DriverRide, type Plan } from "./api";
import { clearDraft, copyRide, journeyOf, loadRide, newStop, rideOf, setDraft, swapEnds, useDraft, type DraftStop, type RideDraft } from "./draft";
import {
  Action, Between, Chips, Counter, Entry, Heading, HeaderButton, INPUT, Line, LinkButton, Node, Note, Outline, Page, Pair, Panel,
  Path, PICK, Rule, Small, StepBar, Tag, Title, Toggle,
} from "./kit";
import { atMinutes, clock, dayOf, daysBetween, hoursText, longDay, minutesOf, postingClosed, routeTitle } from "./model";
import { useCarPhoto } from "./papers";
import { WithRide } from "./ride-screen";
import { RideSummary, SeatsBySection, type Section } from "./ride-summary";
import { OWNER, ownerRide } from "./routes";

type Slot = "start" | "end" | "stop";

/** "Kodad Bus Stand, Kodad, Telangana" → the town it names. */
const townOf = (label: string) => {
  const parts = label.split(",").map((part) => part.trim()).filter(Boolean);
  return (parts.length > 2 ? parts[parts.length - 3] : parts[0]) ?? label;
};

function PlacePicker({ slot, onClose }: { slot: Slot | null; onClose: () => void }) {
  const t = useT();
  const stops = useDraft((draft) => draft.stops);
  const title = slot === "stop" ? "owner.text.74" : slot === "end" ? "owner.v3.whereTo" : "owner.v3.whereFrom";
  return (
    <Sheet open={slot !== null} onOpenChange={(open) => !open && onClose()} title={t(title)}>
      <View className="pb-3">
        <PlaceSearch
          placeholder={t("owner.text.57")}
          onPick={(found) => {
            const stop = newStop({
              town: townOf(found.label),
              meeting_point: found.label.slice(0, 200),
              latitude: Number(found.latitude),
              longitude: Number(found.longitude),
            });
            setDraft(slot === "stop" ? { stops: [...stops, stop] } : slot === "end" ? { end: stop } : { start: stop });
            onClose();
          }}
        />
      </View>
    </Sheet>
  );
}

function PlaceEnd({ slot, place, onPress }: { slot: "start" | "end"; place: DraftStop | null; onPress: () => void }) {
  const t = useT();
  const label = t(slot === "start" ? "owner.v3.leavingFrom" : "owner.v3.goingTo");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${place?.town ?? t("owner.v3.choosePlace")}`}
      onPress={onPress}
      className="min-h-[61px] flex-row items-center gap-[17px] py-2 pl-1 pr-14 active:opacity-70"
    >
      <Node kind={slot} />
      <View className="min-w-0 flex-1">
        <Small>{label}</Small>
        <LineClamp className={cn("text-base font-extrabold leading-[21px] tracking-[-0.5px]", place ? "text-text" : "text-text-muted")}>
          {place?.town ?? t("owner.v3.choosePlace")}
        </LineClamp>
      </View>
    </Pressable>
  );
}

/** Both ends, the exact meeting points, and what passengers should know. */
function Places({ draft, onChoose, note = true }: { draft: RideDraft; onChoose: (slot: Slot) => void; note?: boolean }) {
  const t = useT();
  const point = (slot: "start" | "end", label: string) =>
    draft[slot] ? (
      <Entry label={label}>
        <FluidTextInput
          value={draft[slot].meeting_point}
          onChangeText={(meeting_point) => setDraft({ [slot]: { ...draft[slot]!, meeting_point } })}
          maxLength={200}
          className={INPUT}
        />
      </Entry>
    ) : null;
  return (
    <Panel>
      <View>
        <PlaceEnd slot="start" place={draft.start} onPress={() => onChoose("start")} />
        <View className="ml-[34px] mr-14 h-px bg-line" />
        <View pointerEvents="none" className="absolute left-[10px] top-[38px] h-[45px] w-px overflow-hidden">
          <Svg width={1} height={45}>
            <Stroke x1={0.5} y1={0} x2={0.5} y2={45} stroke={PALETTE.warm[400]} strokeDasharray="4 3" />
          </Svg>
        </View>
        <PlaceEnd slot="end" place={draft.end} onPress={() => onChoose("end")} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("owner.v3.swap")}
          onPress={swapEnds}
          className="absolute right-0 top-1/2 -mt-[22px] size-11 items-center justify-center rounded-full border border-line bg-surface active:bg-surface-hover"
        >
          <ArrowUpDown size={21} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
        </Pressable>
      </View>
      <Rule />
      {point("start", t("owner.text.91"))}
      {point("end", t("owner.text.90"))}
      {note ? <Instructions note={draft.note} /> : null}
    </Panel>
  );
}

function Instructions({ note }: { note: string }) {
  const t = useT();
  return (
    <Entry label={t("owner.v3.instructions")}>
      <FluidTextInput
        value={note}
        onChangeText={(next) => setDraft({ note: next })}
        maxLength={300}
        placeholder={t("owner.v3.findUs")}
        placeholderTextColor={COLOR_TOKENS.textMuted}
        className={INPUT}
      />
    </Entry>
  );
}

function When() {
  const t = useT();
  const departsAt = useDraft((draft) => draft.departsAt);
  const [today] = useState(() => Date.now());
  const days = daysBetween(dayOf(today), dayOf(today + 30 * 86_400_000));
  const day = departsAt === null ? "" : dayOf(departsAt);
  const minutes = departsAt === null ? 360 : minutesOf(departsAt);
  const times = Array.from({ length: 96 }, (_, at) => at * 15);
  return (
    <View className="flex-row gap-3">
      <View className="min-w-0 flex-1">
        <Entry label={t("owner.v3.travelDate")}>
          <Select
            {...PICK}
            value={day}
            options={[{ value: "", label: t("owner.text.59") }, ...days.map((value) => ({ value, label: longDay(value) }))]}
            onChange={(event) => setDraft({ departsAt: event.target.value ? atMinutes(event.target.value, minutes).getTime() : null })}
          />
        </Entry>
      </View>
      <View className="min-w-0 flex-1">
        <Entry label={t("owner.v3.departureTime")}>
          <Select
            {...PICK}
            value={String(minutes)}
            options={times.map((value) => ({ value: String(value), label: clock(atMinutes("2027-01-01", value)) }))}
            onChange={(event) => setDraft({ departsAt: atMinutes(day || dayOf(today + 86_400_000), Number(event.target.value)).getTime() })}
          />
        </Entry>
      </View>
    </View>
  );
}

const USES = [
  { value: "BOTH", label: "owner.text.64" },
  { value: "PICKUP", label: "owner.text.65" },
  { value: "DROP", label: "owner.text.66" },
] as const;

const rupees = (paise: number) => String(Math.round(paise / 100));
const paiseOf = (text: string) => Number(text.replace(/\D/g, "") || 0) * 100;

/** A stop, with where to meet, who it is for and what it costs from the start. */
function StopEditor({ index, plan, onClose }: { index: number | null; plan: Plan | undefined; onClose: () => void }) {
  const t = useT();
  const draft = useDraft();
  const [shown, setShown] = useState(0);
  if (index !== null && index !== shown) setShown(index);
  const stop = draft.stops[shown];
  const planned = plan?.stops[shown + 1];
  const change = (next: Partial<DraftStop>) =>
    setDraft({ stops: draft.stops.map((each, at) => (at === shown ? { ...each, ...next } : each)) });
  return (
    <Sheet open={index !== null} onOpenChange={(open) => !open && onClose()} title={t("owner.text.61")}
      footer={<Action label={t("owner.text.82")} onPress={onClose} />}>
      {stop ? (
        <View className="gap-3 pb-3">
          <Title>{stop.town}</Title>
          {planned && planned.detour_m > (plan?.detour_warning_m ?? 0) ? (
            <Note tone="warning" icon={Route}>
              {t("owner.post.detour", { km: Math.round(planned.detour_m / 1000), time: hoursText(planned.detour_s) })}
            </Note>
          ) : planned ? (
            <Note tone="good">{t("owner.v3.onWay")}</Note>
          ) : null}
          <Entry label={t("owner.text.62")}>
            <FluidTextInput value={stop.meeting_point} onChangeText={(meeting_point) => change({ meeting_point })} maxLength={200} className={INPUT} />
          </Entry>
          {planned && plan ? (
            <View className="flex-row items-end gap-3">
              <View className="min-w-0 flex-1">
                {/* Worked out from the road, so it is shown and not typed. */}
                <Entry label={t("owner.stop.minutes")}>
                  <FluidTextInput
                    editable={false}
                    value={String(Math.round((Date.parse(planned.planned_at) - Date.parse(plan.departs_at)) / 60_000))}
                    className={cn(INPUT, "bg-surface-sunken text-text-secondary")}
                  />
                </Entry>
              </View>
              <View className="min-w-0 flex-1">
                <Entry label={t("owner.v3.fareFromStart")}>
                  <FluidTextInput
                    keyboardType="number-pad"
                    value={rupees(stop.price_paise ?? planned.price_paise)}
                    onChangeText={(text) => change({ price_paise: paiseOf(text) })}
                    className={INPUT}
                  />
                </Entry>
              </View>
            </View>
          ) : null}
          <Entry label={t("owner.text.63")}>
            <Select
              {...PICK}
              value={stop.use}
              options={USES.map((use) => ({ value: use.value, label: t(use.label) }))}
              onChange={(event) => change({ use: event.target.value as DraftStop["use"] })}
            />
          </Entry>
          {planned ? (
            <Small>{t("owner.post.limits", { suggested: formatMoney(planned.suggested_paise), maximum: formatMoney(planned.maximum_paise) })}</Small>
          ) : null}
          {planned && (stop.price_paise ?? 0) > planned.maximum_paise ? (
            <Note tone="danger">{t("owner.v3.enterLess", { maximum: formatMoney(planned.maximum_paise) })}</Note>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}

/** Each stop the driver added, with its meeting point and fare, and "Add a stop". */
function Stops({
  draft,
  plan,
  max,
  onAdd,
  onEdit,
}: {
  draft: RideDraft;
  plan: Plan | undefined;
  max: number;
  onAdd: () => void;
  onEdit: (at: number) => void;
}) {
  const t = useT();
  return (
    <>
      <Heading>{t("owner.text.88")}</Heading>
      {draft.stops.map((stop, at) => {
        const planned = plan?.stops[at + 1];
        const locked = Boolean(stop.id && draft.lockedStopIds.includes(stop.id));
        const use = USES.find((each) => each.value === stop.use)!;
        const price = stop.price_paise ?? planned?.price_paise;
        return (
          <Panel key={`${stop.latitude},${stop.longitude}`}>
            <Between>
              <Pair title={stop.town} detail={[planned ? clock(planned.planned_at) : null, t(use.label)].filter(Boolean).join(" · ")} />
              {locked ? (
                <Tag tone="good" icon={Lock} label={t("owner.v3.booked1")} />
              ) : (
                <View className="flex-row gap-2">
                  <HeaderButton label={t("owner.v3.editStop", { town: stop.town })} icon={Pencil} onPress={() => onEdit(at)} />
                  <HeaderButton
                    danger
                    label={t("owner.post.removeStop", { town: stop.town })}
                    icon={Trash2}
                    onPress={() => setDraft({ stops: draft.stops.filter((_, other) => other !== at) })}
                  />
                </View>
              )}
            </Between>
            <Line label={t("owner.text.62")} value={stop.meeting_point} />
            {price === undefined ? null : (
              <Line label={t("owner.v3.fareFrom", { town: draft.start?.town ?? "" })} value={formatMoney(price)} />
            )}
            {planned && planned.detour_m > (plan?.detour_warning_m ?? 0) ? (
              <Note tone="warning" icon={Route}>
                {t("owner.stop.detour", { km: Math.round(planned.detour_m / 1000), time: hoursText(planned.detour_s) })}
              </Note>
            ) : null}
          </Panel>
        );
      })}
      {draft.stops.length < max ? (
        <Outline icon={Plus} label={t("owner.text.74")} onPress={onAdd} />
      ) : null}
      <Small>{t("owner.v3.stopChoice", { count: max })}</Small>
    </>
  );
}

/** What a seat costs on each part, from the fares along the route. */
function sectionsOf(draft: RideDraft, plan: Plan): Section[] {
  const places = [draft.start!, ...draft.stops, draft.end!];
  const fare = places.map((place, at) => (at ? (place.price_paise ?? plan.stops[at]?.price_paise ?? 0) : 0));
  return places.slice(1).map((place, at) => ({
    from_town: places[at]!.town,
    to_town: place.town,
    price_paise: fare[at + 1]! - fare[at]!,
    seats_left: draft.seats,
  }));
}

function Seats({ draft, max }: { draft: RideDraft; max: number }) {
  const t = useT();
  const low = Math.max(1, draft.takenSeats);
  return (
    <Between>
      <Pair
        title={t("owner.text.75")}
        detail={draft.takenSeats ? t("owner.v3.cantGoLower", { count: draft.takenSeats }) : t("owner.v3.upTo", { count: max })}
      />
      <Counter label={t("owner.text.75")} value={draft.seats} min={low} max={max} onChange={(seats) => setDraft({ seats })} />
    </Between>
  );
}

/** The seats and the full route's price, with what each part then costs. */
function Money({ draft, plan, max }: { draft: RideDraft; plan: Plan; max: number }) {
  const t = useT();
  const full = plan.stops[plan.stops.length - 1]!;
  const price = draft.end!.price_paise ?? full.price_paise;
  return (
    <Panel>
      <Seats draft={draft} max={max} />
      <Rule />
      <Entry label={t("owner.v3.fullPrice")}>
        <FluidTextInput
          keyboardType="number-pad"
          value={rupees(price)}
          onChangeText={(text) => setDraft({ end: { ...draft.end!, price_paise: paiseOf(text) } })}
          className={INPUT}
        />
      </Entry>
      <Line label={t("owner.v3.suggested")} value={formatMoney(full.suggested_paise)} />
      <Line label={t("owner.v3.maximum")} value={formatMoney(full.maximum_paise)} />
      {price > full.maximum_paise ? <Note tone="danger">{t("owner.v3.enterLess", { maximum: formatMoney(full.maximum_paise) })}</Note> : null}
      {sectionsOf(draft, plan).map((part) => (
        <Line key={`${part.from_town}-${part.to_town}`} label={routeTitle(part.from_town, part.to_town)} value={formatMoney(part.price_paise)} />
      ))}
    </Panel>
  );
}

function Preferences({ draft, womenAllowed }: { draft: RideDraft; womenAllowed: boolean }) {
  const t = useT();
  const why = draft.booked ? "owner.v3.lockedAfter" : womenAllowed ? null : "owner.v3.forWomen";
  return (
    <Panel>
      <Heading>{t("owner.text.85")}</Heading>
      {why ? (
        <Between>
          <Pair title={t("owner.text.67")} detail={t(why)} />
          <Lock size={21} strokeWidth={1.85} color={COLOR_TOKENS.text} />
        </Between>
      ) : (
        <Toggle label={t("owner.text.67")} on={draft.women_only} onChange={(women_only) => setDraft({ women_only })} />
      )}
      <Toggle label={t("owner.text.68")} on={draft.smoking} onChange={(smoking) => setDraft({ smoking })} />
      <Toggle label={t("owner.text.69")} on={draft.large_bags} onChange={(large_bags) => setDraft({ large_bags })} />
      <Toggle label={t("owner.text.70")} on={draft.pets} onChange={(pets) => setDraft({ pets })} />
      <Toggle label={t("owner.text.71")} on={draft.instant} onChange={(instant) => setDraft({ instant })} />
    </Panel>
  );
}

const TITLES = ["owner.text.38", "owner.text.87", "owner.text.92", "owner.text.93"] as const;
const NEXT = ["owner.v3.chooseStops", "owner.text.92", "owner.text.93"] as const;

function Review({ draft, plan, car, photoUrl }: { draft: RideDraft; plan: Plan; car: DriverHome["car"] | undefined; photoUrl: string | null }) {
  const t = useT();
  const price = draft.end!.price_paise ?? plan.stops[plan.stops.length - 1]!.price_paise;
  const yes = (on: boolean) => t(on ? "owner.text.99" : "owner.text.100");
  const allowed = (on: boolean) => t(on ? "owner.text.101" : "owner.text.100");
  return (
    <>
      <RideSummary
        departsAt={plan.departs_at}
        stops={plan.stops.map((stop, at) => ({ key: `${at}`, title: stop.town, detail: stop.meeting_point, time: clock(stop.planned_at) }))}
        car={car ? { name: car.make_model, plate: car.registration_number, photoUrl } : null}
      />
      <SeatsBySection sections={sectionsOf(draft, plan)} />
      <Panel>
        <Line label={t("owner.v3.fullRoute")} value={t("owner.v3.perSeatShort", { price: formatMoney(price) })} />
        <Line label={t("owner.v3.seatsOffered")} value={String(draft.seats)} />
        <Line strong label={t("owner.v3.ifFull")} value={formatMoney(price * draft.seats)} />
        <Small>{t("owner.v3.platformFee")}</Small>
      </Panel>
      <Panel>
        <Line label={t("owner.text.76")} value={t(draft.instant ? "owner.text.97" : "owner.text.98")} />
        <Line label={t("owner.text.67")} value={yes(draft.women_only)} />
        <Line label={t("owner.text.77")} value={allowed(draft.smoking)} />
        <Line label={t("owner.text.78")} value={yes(draft.large_bags)} />
        <Line label={t("owner.text.79")} value={allowed(draft.pets)} />
      </Panel>
    </>
  );
}

/** Prices the journey once typing pauses. The last answer for as many stops stays up meanwhile, so
 *  the field being typed in never leaves the page. */
function useSettledPlan(body: ReturnType<typeof journeyOf>) {
  const wanted = body ? JSON.stringify(body) : "";
  const [asked, setAsked] = useState(wanted);
  const [kept, setKept] = useState<Plan>();
  useEffect(() => {
    const timer = setTimeout(() => setAsked(wanted), 500);
    return () => clearTimeout(timer);
  }, [wanted]);
  const plan = usePlan(asked ? (JSON.parse(asked) as NonNullable<typeof body>) : null);
  if (plan.data && plan.data !== kept) setKept(plan.data);
  const last = plan.data ?? kept;
  const planned = body && last?.stops.length === (body.stops?.length ?? 0) + 2 ? last : undefined;
  return { plan, planned, settled: asked === wanted && !plan.isFetching };
}

/** A new ride in four steps; a posted one is changed on a single page. */
function Journey() {
  const t = useT();
  const router = useRouter();
  const draft = useDraft();
  const home = useDriverHome();
  const ownPhoto = useCarPhoto();
  const editing = draft.rideId !== null;
  const [step, setStep] = useState(0);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [editStop, setEditStop] = useState<number | null>(null);
  const [copy, setCopy] = useState<"idle" | "busy" | "none" | "failed">("idle");
  const body = journeyOf(draft);
  const { plan, planned, settled } = useSettledPlan(body);
  const save = useSaveRide(draft.rideId);
  const car = home.data?.car;
  const maxSeats = car?.passenger_seats ?? 6;
  const maxStops = home.data?.rules?.max_stops ?? 5;
  const blocked = planned?.clash || planned?.problem?.message || "";
  const ready = Boolean(body && settled && plan.data && !blocked);
  const overpriced = planned
    ? [...draft.stops, draft.end].some((stop, at) => (stop?.price_paise ?? 0) > (planned.stops[at + 1]?.maximum_paise ?? Infinity))
    : false;

  const publish = () => {
    const ride = rideOf(draft);
    if (ride) save.mutate(ride, {
      onSuccess: (saved) => {
        clearDraft();
        router.replace(`${ownerRide(saved.id)}${editing ? "" : "?published=1"}` as never);
      },
    });
  };
  const copyLast = () => {
    setCopy("busy");
    fetchLastRide()
      .then((ride) => {
        if (ride) copyRide(ride);
        setCopy(ride ? "idle" : "none");
      })
      .catch(() => setCopy("failed"));
  };
  const last = editing || step === TITLES.length - 1;
  const Icon = !last ? ArrowRight : editing ? null : Check;

  return (
    <Page
      title={t(editing ? "owner.text.81" : TITLES[step]!)}
      backTo={editing ? ownerRide(draft.rideId!) : OWNER.home}
      onBack={!editing && step ? () => setStep(step - 1) : undefined}
      footer={
        <Action
          icon={Icon ?? undefined}
          label={t(editing ? "owner.text.94" : last ? "owner.text.95" : NEXT[step]!)}
          busy={save.isPending || (body !== null && (!settled || plan.isFetching))}
          disabled={!ready || ((last || step >= 2) && overpriced)}
          onPress={last ? publish : () => setStep(step + 1)}
        />
      }
    >
      {editing ? null : <StepBar step={step + 1} of={TITLES.length} />}
      {plan.isError ? <Note tone="warning">{describeError(plan.error, "read").message}</Note> : null}
      {save.isError ? <Note tone="danger">{describeError(save.error, "mutation").message}</Note> : null}
      {blocked && (editing || step > 0) ? <Note tone="danger" icon={CalendarX}>{blocked}</Note> : null}

      {editing ? (
        <>
          {draft.booked ? (
            <>
              <Note icon={Lock}>{t("owner.v3.lockedNotice", { minutes: home.data?.rules?.max_delay_minutes ?? 15 })}</Note>
              <Panel>
                <Seats draft={draft} max={maxSeats} />
              </Panel>
            </>
          ) : (
            <>
              <Places draft={draft} onChoose={setSlot} note={false} />
              <When />
              {planned && draft.end ? <Money draft={draft} plan={planned} max={maxSeats} /> : null}
            </>
          )}
          <Stops draft={draft} plan={planned} max={maxStops} onAdd={() => setSlot("stop")} onEdit={setEditStop} />
          <Panel>
            <Instructions note={draft.note} />
          </Panel>
          <Preferences draft={draft} womenAllowed={Boolean(car?.woman_verified)} />
        </>
      ) : null}

      {!editing && step === 0 ? (
        <>
          <Between>
            <Heading>{t("owner.text.86")}</Heading>
            <LinkButton label={t("owner.v3.copyLast")} onPress={copyLast} />
          </Between>
          {copy === "none" ? <Note>{t("owner.v3.noLastRide")}</Note> : null}
          {copy === "failed" ? <Note tone="warning">{t("owner.text.44")}</Note> : null}
          <Places draft={draft} onChoose={setSlot} />
          <When />
          {blocked ? <Note tone="danger" icon={CalendarX}>{blocked}</Note> : null}
          {planned?.waiting_people ? (
            <Note icon={BellRing}>{t(planned.waiting_people === 1 ? "owner.v3.ridersRouteOne" : "owner.home.waiting", { count: planned.waiting_people })}</Note>
          ) : null}
        </>
      ) : null}

      {!editing && step === 1 ? (
        <>
          {planned ? (
            <Panel>
              <Path
                stops={planned.stops.map((stop, at) => ({ key: `${at}`, title: stop.town, detail: stop.meeting_point, time: clock(stop.planned_at) }))}
              />
            </Panel>
          ) : null}
          <Stops draft={draft} plan={planned} max={maxStops} onAdd={() => setSlot("stop")} onEdit={setEditStop} />
          {planned?.suggestions.length && draft.stops.length < maxStops ? (
            <>
              <Heading>{t("owner.text.89")}</Heading>
              <Chips
                label={t("owner.text.89")}
                options={planned.suggestions.slice(0, 3).map((place) => ({ value: place.town, label: place.town }))}
                chosen={null}
                onChoose={(town) => {
                  const place = planned.suggestions.find((each) => each.town === town);
                  if (place) setDraft({ stops: [...draft.stops, newStop(place)] });
                }}
              />
            </>
          ) : null}
        </>
      ) : null}

      {!editing && step === 2 && planned && draft.end ? (
        <>
          <Title detail={t("owner.text.84")}>{t("owner.v3.shareCost")}</Title>
          <Money draft={draft} plan={planned} max={maxSeats} />
          <Preferences draft={draft} womenAllowed={Boolean(car?.woman_verified)} />
        </>
      ) : null}

      {!editing && step === 3 && planned && draft.end ? (
        <>
          <Review
            draft={draft}
            plan={planned}
            car={car}
            photoUrl={home.data?.live_ride?.car_photo_url ?? home.data?.next_ride?.car_photo_url ?? ownPhoto}
          />
          <LinkButton icon={Pencil} label={t("owner.text.80")} onPress={() => setStep(0)} />
        </>
      ) : null}

      <PlacePicker slot={slot} onClose={() => setSlot(null)} />
      <StopEditor index={editStop} plan={planned} onClose={() => setEditStop(null)} />
    </Page>
  );
}

export function OwnerPostScreen() {
  // Left over from changing a ride: a new one starts empty.
  const editing = useDraft((draft) => draft.rideId !== null);
  useEffect(() => {
    if (editing) clearDraft();
  }, [editing]);
  const home = useDriverHome({ watch: false }).data;
  // The server refuses these, so the owner hears it before filling anything in.
  if (home && (postingClosed(home) || !home.car)) return <CannotPost home={home} />;
  return <Journey />;
}

function CannotPost({ home }: { home: DriverHome }) {
  const t = useT();
  const router = useRouter();
  const [text, label, path] = home.is_suspended
    ? ["owner.text.39", "owner.text.53", OWNER.documents]
    : !home.open
      ? ["owner.text.40", "owner.text.35", OWNER.rides]
      : ["owner.post.needsCar", "owner.home.setup", OWNER.join];
  return (
    <Page
      title={t("owner.text.38")}
      backTo={OWNER.home}
      footer={<Action label={t(label)} onPress={() => router.replace(path as never)} />}
    >
      <Note tone={home.is_suspended ? "danger" : "warning"}>{t(text)}</Note>
    </Page>
  );
}

function LoadRide({ ride }: { ride: DriverRide }) {
  useEffect(() => loadRide(ride), [ride]);
  return null;
}

/** Booked stops and prices are held by the server; it says so if a change isn't allowed. */
export function OwnerEditScreen({ rideId }: { rideId: string }) {
  const t = useT();
  const loaded = useDraft((draft) => draft.rideId);
  return (
    <WithRide rideId={rideId} title={t("owner.text.81")}>
      {(ride) => {
        if (loaded !== ride.id) return <LoadRide ride={ride} />;
        return <Journey />;
      }}
    </WithRide>
  );
}
