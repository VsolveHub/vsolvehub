// D3, the owner's car and the agreement that makes this cost sharing and not a taxi.
import { COLOR_TOKENS, FluidTextInput, Sheet, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { ArrowRight, FileText } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { usePartnerApplication } from "@/features/application/queries";

import { useDriverHome, useSaveCar, type DriverHome } from "./api";
import {
  Action, Between, CheckRow, Counter, Entry, Heading, INPUT, LinkButton, Note, Page, PageState, Pair, Panel, StepBar, Steps, Toggle,
} from "./kit";
import { needsPaper, PaperRow } from "./papers";

const TERMS = ["owner.terms.own", "owner.terms.limit", "owner.terms.papers", "owner.terms.booked"] as const;

function CarForm({ car, approved }: { car: DriverHome["car"]; approved: boolean }) {
  const t = useT();
  const router = useRouter();
  const save = useSaveCar();
  const [model, setModel] = useState(car?.make_model ?? "");
  const [colour, setColour] = useState(car?.colour ?? "");
  const [plate, setPlate] = useState(car?.registration_number ?? "");
  const [seats, setSeats] = useState(car?.passenger_seats ?? 4);
  const [ac, setAc] = useState(car?.has_ac ?? true);
  const [women, setWomen] = useState(car?.wants_women_only ?? false);
  const [agreed, setAgreed] = useState(car?.terms_accepted ?? false);
  const [terms, setTerms] = useState(false);
  const application = usePartnerApplication().data;
  const complete = model.trim() && colour.trim() && plate.trim().length >= 6 && agreed && !(application && !approved && needsPaper(application, "CAR_PHOTO"));

  const submit = () =>
    save.mutate(
      {
        make_model: model.trim(),
        colour: colour.trim(),
        registration_number: plate.trim().toUpperCase(),
        passenger_seats: seats,
        has_ac: ac,
        wants_women_only: women,
        accept_terms: agreed,
      },
      { onSuccess: () => (approved ? router.back() : router.push("/apply/review" as never)) },
    );

  return (
    <Page
      title={t("owner.text.0")}
      backTo="/apply/documents"
      footer={
        <Action
          icon={approved ? undefined : ArrowRight}
          label={t(approved ? "owner.text.8" : "owner.v3.submitApplication")}
          disabled={!complete}
          busy={save.isPending}
          onPress={submit}
        />
      }
    >
      {approved ? null : <StepBar step={2} of={3} />}
      {save.isError ? <Note tone="danger">{describeError(save.error, "mutation").message}</Note> : null}
      <Panel>
        <Entry label={t("owner.text.1")}>
          <FluidTextInput value={model} onChangeText={setModel} maxLength={60} placeholder={t("owner.text.202")} placeholderTextColor={COLOR_TOKENS.textMuted} className={INPUT} />
        </Entry>
        <Entry label={t("owner.text.2")}>
          <FluidTextInput value={colour} onChangeText={setColour} maxLength={30} className={INPUT} />
        </Entry>
        <Entry label={t("owner.text.3")}>
          <FluidTextInput value={plate} onChangeText={setPlate} maxLength={15} autoCapitalize="characters" className={INPUT} />
        </Entry>
        <Between>
          <Pair title={t("owner.text.4")} detail={t("owner.v3.excludesDriver")} />
          <Counter label={t("owner.text.4")} value={seats} min={1} max={6} onChange={setSeats} />
        </Between>
        <Toggle label={t("owner.text.5")} on={ac} onChange={setAc} />
        <Toggle label={t("owner.text.6")} on={women} onChange={setWomen} />
      </Panel>
      {application && !approved ? <PaperRow application={application} kind="CAR_PHOTO" /> : null}
      <Panel>
        <Heading>{t("owner.text.9")}</Heading>
        <CheckRow label={t("owner.text.7")} on={agreed} onChange={setAgreed} />
        <LinkButton icon={FileText} label={t("owner.v3.readTerms")} onPress={() => setTerms(true)} />
      </Panel>
      <Sheet
        open={terms}
        onOpenChange={setTerms}
        title={t("owner.v3.terms")}
        footer={<Action label={t("owner.v3.close")} onPress={() => setTerms(false)} />}
      >
        <View className="pb-3">
          <Steps done={TERMS.length - 1} steps={TERMS.map((key) => ({ title: t(key) }))} />
        </View>
      </Sheet>
    </Page>
  );
}

export function OwnerCarScreen() {
  const t = useT();
  const home = useDriverHome();
  if (home.isPending) return <PageState title={t("owner.text.0")} backTo="/apply/documents" />;
  if (home.isError) {
    return <PageState title={t("owner.text.0")} backTo="/apply/documents" error={home.error} onRetry={() => void home.refetch()} />;
  }
  return <CarForm car={home.data.car} approved={home.data.is_approved} />;
}
