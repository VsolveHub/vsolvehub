// "Message passengers", on the ride, pickup and live trip pages. Their numbers stay private, so a
// passenger is written to, one at a time.
import { Sheet, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { MessageCircle } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import type { Passenger } from "./api";
import { Arrow, LinkButton, Links, Outline, RoundButton, Row } from "./kit";
import { routeTitle } from "./model";
import { ownerChat } from "./routes";

export function MessageButton({ rideId, person, soft }: { rideId: string; person: Passenger; soft?: boolean }) {
  const router = useRouter();
  const t = useT();
  return (
    <View>
      <RoundButton
        soft={soft}
        label={t("owner.v3.messageName", { name: person.person.name })}
        icon={MessageCircle}
        onPress={() => router.push(ownerChat(person.id, rideId) as never)}
      />
      {person.unread_messages ? <View pointerEvents="none" className="absolute right-0 top-0 size-3 rounded-full bg-action" /> : null}
    </View>
  );
}

/** Opens the chat, or asks which passenger when there are several. */
export function MessagePassengers({ rideId, people, button = false }: { rideId: string; people: readonly Passenger[]; button?: boolean }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!people.length) return null;
  const chat = (person: Passenger) => {
    setOpen(false);
    router.push(ownerChat(person.id, rideId) as never);
  };
  const press = () => (people.length === 1 ? chat(people[0]!) : setOpen(true));
  return (
    <>
      {button ? (
        <Outline grow icon={MessageCircle} label={t("owner.v3.chat")} onPress={press} />
      ) : (
        <LinkButton icon={MessageCircle} label={t("owner.v3.messagePassengers")} onPress={press} />
      )}
      {open ? (
        <Sheet open onOpenChange={setOpen} title={t("owner.v3.messagePassengers")}>
          <View className="pb-3">
            <Links>
              {people.map((person) => (
                <Row
                  key={person.id}
                  icon={MessageCircle}
                  title={person.person.name}
                  detail={routeTitle(person.from_town, person.to_town)}
                  end={<Arrow />}
                  onPress={() => chat(person)}
                />
              ))}
            </Links>
          </View>
        </Sheet>
      ) : null}
    </>
  );
}
