// Rental-only content and actions. Other services share the same header, cards and choices.
import { COLOR_TOKENS, Logo, Text, cn } from "@vsolve/mobile-ui";
import { clockLabel, shortDay } from "@vsolve/query/day-calendar";
import { returnDay, type RentalTimes } from "@vsolve/query/self-drive";
import { BOOKINGS_PATH } from "@vsolve/query/vehicle-booking";
import { useRouter } from "expo-router";
import { ArrowRight, Headset, History, Pencil } from "lucide-react-native";
import { Linking, Pressable, View } from "react-native";

import { Header, HeaderButton } from "@/features/pickup-drop";
import { goBackOr } from "@/features/rides/go-back";
import { useIsDesktop } from "@/lib/responsive";
import { talkToUsUrl } from "@/lib/support";

export { Chips, Empty as Nothing, Heading, IconDisk, LinkButton, Note, Panel, Row, Rule } from "@/features/pickup-drop";

/** With a title, a page's header; without one, the search page's, with the logo and My rentals. */
export function SelfDriveHeader({
  title,
  backTo,
  onBack,
}: {
  title?: string;
  backTo: string;
  /** For a page that must not step back through history: what Back does instead. */
  onBack?: () => void;
}) {
  const router = useRouter();

  const isDesktop = useIsDesktop();
  if (isDesktop) return null;
  return (
    <Header
      title={title || <Logo />}
      onBack={onBack ?? (() => goBackOr(router, backTo as never))}
      actions={
        <>
          {title ? null : <HeaderButton label="My rentals" icon={History} onPress={() => router.push(BOOKINGS_PATH as never)} />}
          <HeaderButton
            label="Help and support"
            icon={Headset}
            onPress={() => void Linking.openURL(talkToUsUrl("Hi, I need help with a self-drive rental."))}
          />
        </>
      }
    />
  );
}

function PeriodEnd({ label, day, time }: { label: string; day: string; time: string }) {
  return (
    <View className="min-w-0 shrink">
      <Text className="text-sm font-bold text-text">{label}</Text>
      <Text className="mt-1 text-xs font-medium text-text-secondary">{`${shortDay(day)}, ${clockLabel(time)}`}</Text>
    </View>
  );
}

/** "Rental starts → Return by". A button when the dates can be changed. */
export function Period({
  start,
  end,
  time,
  onPress,
}: {
  start: string;
  end: string | null;
  time: string;
  onPress?: () => void;
}) {
  const row = (
    <>
      <PeriodEnd label="Rental starts" day={start} time={time} />
      <ArrowRight size={18} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
      {end ? (
        <PeriodEnd label="Return by" day={end} time={time} />
      ) : (
        <View className="min-w-0 shrink">
          <Text className="text-sm font-bold text-text">Return by</Text>
          <Text className="mt-1 text-xs font-medium text-text-secondary">Choose a day</Text>
        </View>
      )}
      {onPress ? <Pencil size={18} strokeWidth={1.85} color={COLOR_TOKENS.textLink} /> : null}
    </>
  );
  const look = "min-h-touch-lg flex-row items-center justify-between gap-1.5";
  if (!onPress) return <View className={look}>{row}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityHint="Changes the rental dates" onPress={onPress} className={cn(look, "active:opacity-70")}>
      {row}
    </Pressable>
  );
}

export function TimesPeriod({ times, onPress }: { times: RentalTimes; onPress: () => void }) {
  return <Period start={times.day} end={returnDay(times)} time={times.time} onPress={onPress} />;
}
