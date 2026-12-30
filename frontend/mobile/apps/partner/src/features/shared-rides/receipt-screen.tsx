// D24, the receipt for one finished ride.
import { formatMoney, useT } from "@vsolve/mobile-ui";
import { Landmark, Share2 } from "lucide-react-native";
import { Share } from "react-native";

import type { DriverRide } from "./api";
import { Heading, Line, LinkButton, Note, Page, Panel, Small, Title, useCount } from "./kit";
import { moment, routeTitle } from "./model";
import { WithRide } from "./ride-screen";
import { ownerRide } from "./routes";

/** Who paid for a seat: those who travelled, and those who missed it (still paid to the owner). */
const paidFor = (ride: DriverRide) =>
  ride.passengers.filter((person) => person.status === "DROPPED" || person.status === "NO_SHOW");

function Receipt({ ride }: { ride: DriverRide }) {
  const t = useT();
  const n = useCount();
  const people = paidFor(ride);
  const title = routeTitle(ride.from_town, ride.to_town);
  const lines = people.map((person) => ({
    key: person.id,
    label: [
      t("owner.v3.personTo", { name: person.person.name.split(" ")[0] ?? "", town: person.to_town }),
      ...(person.seats > 1 ? [n(person.seats, "seat")] : []),
      ...(person.status === "NO_SHOW" ? [t("owner.v3.noShow")] : []),
    ].join(" · "),
    value: formatMoney(person.share_paise),
  }));
  const share = () =>
    void Share.share({
      message: [
        `${t("owner.receipt.title")} · ${ride.code}`,
        `${title} · ${moment(ride.departs_at)}`,
        ...lines.map((line) => `${line.label}: ${line.value}`),
        `${t("owner.receipt.earned")}: ${formatMoney(ride.earned_paise)}`,
      ].join("\n"),
    }).catch(() => undefined);
  return (
    <Page title={t("owner.text.49")} backTo={ownerRide(ride.id)} dock="earnings">
      <Title detail={moment(ride.departs_at)}>{title}</Title>
      <Panel>
        <Heading>{t("owner.v3.rideEarnings")}</Heading>
        {lines.map((line) => (
          <Line key={line.key} label={line.label} value={line.value} />
        ))}
        <Line strong label={t("owner.v3.totalEarned")} value={formatMoney(ride.earned_paise)} />
        <Small>{t("owner.v3.paidNoShow")}</Small>
        <Note tone="good" icon={Landmark}>{t("owner.text.193")}</Note>
      </Panel>
      <LinkButton label={t("owner.receipt.save")} icon={Share2} onPress={share} />
    </Page>
  );
}

export function OwnerReceiptScreen({ rideId }: { rideId: string }) {
  const t = useT();
  return (
    <WithRide rideId={rideId} title={t("owner.receipt.title")}>
      {(ride) => <Receipt ride={ride} />}
    </WithRide>
  );
}
