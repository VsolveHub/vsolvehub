import { Text } from "@vsolve/mobile-ui";
import { addDays } from "@vsolve/query/day-calendar";
import { MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";

import { useToday } from "./today";
import { useState } from "react";
import { View } from "react-native";

import { Calendar } from "./date-parts";
import { Between, Counter, Rule, Small, useOpenings } from "./kit";
import { dayText, seatsText } from "./model";
import { useOutstation } from "./store";

interface DateSeatsProps {
  open: boolean;
  onClose: () => void;
  aheadDays: number;
  maxSeats: number;
}

/** C3. The travel date and how many seats, for a shared trip. */
export function DateSeatsSheet(props: DateSeatsProps) {
  return <Choice key={useOpenings(props.open)} {...props} />;
}

function Choice({ open, onClose, aheadDays, maxSeats }: DateSeatsProps) {
  const { day: savedDay, seats: savedSeats, set } = useOutstation();
  const [day, setDay] = useState(savedDay);
  const [seats, setSeats] = useState(savedSeats);
  const today = useToday();
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Date & seats"
      footer={
        <MainButton
          onPress={() => {
            set({ day, seats });
            onClose();
          }}
        >
          {`Done · ${dayText(day)} · ${seatsText(seats)}`}
        </MainButton>
      }
    >
      <View className="gap-4 pb-3">
        <Calendar day={day} first={today} last={addDays(today, aheadDays)} onChoose={setDay} />
        <Rule />
        <Between>
          <View className="min-w-0 flex-1">
            <Text className="text-base font-bold text-text">Passengers</Text>
            <Small>{`Up to ${maxSeats} in a larger car`}</Small>
          </View>
          <Counter label="passengers" value={seats} max={maxSeats} onChange={setSeats} />
        </Between>
      </View>
    </Sheet>
  );
}
