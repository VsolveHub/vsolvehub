import { useRouter } from "expo-router";
import { Flag, Headset, MessageCircle, ShieldAlert } from "lucide-react-native";
import { Linking } from "react-native";

import { Arrow, HelpSheet, Row, Rule } from "@/features/pickup-drop";
import { SUPPORT, talkToUsUrl } from "@/lib/support";

import { bookingPath } from "./routes";

export const callSupport = () => void Linking.openURL(SUPPORT.phone?.telHref ?? `mailto:${SUPPORT.email}`);

/** Help & safety, from any Outstation page. A booking adds its safety centre and its report page. */
export function SupportSheet({ open, onClose, bookingId }: { open: boolean; onClose: () => void; bookingId?: string }) {
  const router = useRouter();
  const go = (path: string) => {
    onClose();
    router.push(path as never);
  };
  return (
    <HelpSheet open={open} onOpenChange={(next) => !next && onClose()} title="Help & safety">
      <Row
        icon={Headset}
        title={SUPPORT.phone ? "Call support" : "Email support"}
        detail={SUPPORT.phone ? `Trip and booking questions · ${SUPPORT.phoneHours}` : SUPPORT.email}
        end={<Arrow />}
        onPress={callSupport}
      />
      <Rule />
      <Row
        icon={MessageCircle}
        title="Write to us"
        detail="We’ll reply on WhatsApp"
        end={<Arrow />}
        onPress={() => void Linking.openURL(talkToUsUrl("Hi, I need help with an Outstation trip."))}
      />
      {bookingId ? (
        <>
          <Rule />
          <Row
            icon={ShieldAlert}
            title="Safety centre"
            detail="Emergency help and trip sharing"
            end={<Arrow />}
            onPress={() => go(bookingPath(bookingId, "safety"))}
          />
          <Rule />
          <Row icon={Flag} title="Report an issue" end={<Arrow />} onPress={() => go(bookingPath(bookingId, "help"))} />
        </>
      ) : null}
    </HelpSheet>
  );
}
