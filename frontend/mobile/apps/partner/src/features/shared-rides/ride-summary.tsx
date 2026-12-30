// The route card and the seats card that D10, D12 and D20 share.
import { formatMoney, useT } from "@vsolve/mobile-ui";
import { CalendarDays } from "lucide-react-native";
import { useState } from "react";

import { Between, CarRow, Heading, Pair, Panel, Path, Rule, Small, Tag, type PathStop } from "./kit";
import { dayOf, moment, routeTitle } from "./model";

export function RideSummary({
  departsAt,
  stops,
  car,
}: {
  departsAt: string;
  stops: readonly PathStop[];
  car?: { name: string; plate: string; photoUrl: string | null } | null;
}) {
  const t = useT();
  const [now] = useState(() => dayOf(Date.now()));
  const today = dayOf(departsAt) === now;
  return (
    <Panel>
      <Between>
        <Tag icon={CalendarDays} label={t(today ? "owner.text.46" : "owner.text.165")} />
        <Small>{moment(departsAt)}</Small>
      </Between>
      <Path stops={stops} />
      {car ? (
        <>
          <Rule />
          <CarRow {...car} />
        </>
      ) : null}
    </Panel>
  );
}

export interface Section {
  from_town: string;
  to_town: string;
  price_paise: number;
  seats_left: number;
}

export function SeatsBySection({ sections }: { sections: readonly Section[] }) {
  const t = useT();
  return (
    <Panel>
      <Heading>{t("owner.text.154")}</Heading>
      {sections.map((section) => (
        <Between key={`${section.from_town}-${section.to_town}`}>
          <Pair title={routeTitle(section.from_town, section.to_town)} detail={t("owner.perSeat", { price: formatMoney(section.price_paise) })} />
          <Tag
            tone={section.seats_left ? "good" : "warn"}
            label={section.seats_left ? t("owner.free", { count: section.seats_left }) : t("owner.text.162")}
          />
        </Between>
      ))}
      <Small>{t("owner.text.155")}</Small>
    </Panel>
  );
}
