// The app's side of "Add PIN code" (contract 1.162.0), the same flow as the website's
// frontend/apps/partner/features/presence/view/add-pin-dialog.tsx.
import { getApiClient, getCurrentPosition } from "@vsolve/mobile-core";
import { Badge, Button, COLOR_TOKENS, Field, Input, Sheet, Spinner, Text, useT } from "@vsolve/mobile-ui";
import { MAX_REQUESTED_PINS } from "@vsolve/query/partner-areas";
import {
  pinErrorKey,
  pinRequestStatus,
  pinResultView,
  useAddAreaPin,
  useAreaPins,
  useRemoveAreaPin,
  type AreaPinResult,
  type AreaPins,
} from "@vsolve/query/partner-area-pins";
import { LocateFixed, MapPin } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { usePartnerProfile, useUpdatePartnerProfile } from "@/features/profile/queries";

async function currentPosition() {
  return (await getCurrentPosition()).coords;
}

/**
 * The Partner types a PIN code or uses their location. The server adds an open area at once,
 * saves an uncovered PIN for Operations, or asks one more thing: a far PIN, or hours when they
 * have none. After an area is added, a Partner who takes scheduled jobs is asked to agree once.
 */
export function AddPinSheet({
  open,
  onOpenChange,
  onChat,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChat: () => void;
}) {
  const t = useT();
  const flow = useAddAreaPin(getApiClient, currentPosition);
  const pins = useAreaPins(getApiClient, { enabled: open });
  const remove = useRemoveAreaPin(getApiClient);
  const profile = usePartnerProfile();
  const agree = useUpdatePartnerProfile();
  const [agreement, setAgreement] = useState<"asked" | "done">("asked");

  function another() {
    flow.reset();
    agree.reset();
    setAgreement("asked");
  }
  function close(next: boolean) {
    if (!next) another();
    onOpenChange(next);
  }

  const result = flow.result;
  const max = pins.data?.max_requests ?? MAX_REQUESTED_PINS;
  const failure = flow.error ? pinErrorKey(flow.error, max) : null;
  const error = flow.invalid
    ? t("presence.pins.invalid")
    : failure
      ? t(failure.key, failure.params)
      : flow.locateFailed
        ? t("presence.pins.locateFailed")
        : undefined;
  // Only after an area was really added, and only for a Partner who takes scheduled jobs.
  const asksAgreement =
    result?.outcome === "ADDED" &&
    agreement === "asked" &&
    !!profile.data &&
    !profile.data.instant_only &&
    !profile.data.scheduled_consent_at;

  return (
    <Sheet
      open={open}
      onOpenChange={close}
      title={t("presence.pins.title")}
      description={result ? undefined : t("presence.pins.description")}
      footer={
        <Actions
          result={result}
          asksAgreement={asksAgreement}
          adding={flow.adding}
          locating={flow.locating}
          agreeing={agree.isPending}
          onSubmit={flow.submit}
          onBack={flow.back}
          onMove={flow.confirmMove}
          onHours={flow.confirmHours}
          onChat={onChat}
          onAgree={() => agree.mutate({ scheduled_consent: true }, { onSuccess: () => setAgreement("done") })}
          onSkipAgreement={() => setAgreement("done")}
          onAnother={another}
          onDone={() => close(false)}
        />
      }
    >
      {result ? (
        <PinAnswer
          result={result}
          asksAgreement={asksAgreement}
          problem={agree.isError ? t("presence.pins.failed") : error}
        />
      ) : (
        <View className="gap-4">
          <Field label={t("presence.pins.label")} error={error} showOptional={false}>
            <Input
              value={flow.pin}
              keyboardType="number-pad"
              autoComplete="postal-code"
              maxLength={6}
              placeholder="480107"
              returnKeyType="done"
              onChangeText={flow.setPin}
              onSubmitEditing={flow.submit}
            />
          </Field>
          <Button
            variant="outline"
            block
            icon={<LocateFixed size={18} color={COLOR_TOKENS.text} />}
            loading={flow.locating}
            disabled={flow.adding}
            onPress={flow.locate}
          >
            {t("presence.pins.useLocation")}
          </Button>
          <YourPins
            pins={pins.data}
            loading={pins.isLoading}
            busy={flow.adding || remove.isPending}
            onAdd={flow.addPin}
            onRemove={(pin) => remove.mutate(pin)}
          />
        </View>
      )}
    </Sheet>
  );
}

function Actions({
  result,
  asksAgreement,
  adding,
  locating,
  agreeing,
  onSubmit,
  onBack,
  onMove,
  onHours,
  onChat,
  onAgree,
  onSkipAgreement,
  onAnother,
  onDone,
}: {
  result: AreaPinResult | null;
  asksAgreement: boolean;
  adding: boolean;
  locating: boolean;
  agreeing: boolean;
  onSubmit: () => void;
  onBack: () => void;
  onMove: () => void;
  onHours: () => void;
  onChat: () => void;
  onAgree: () => void;
  onSkipAgreement: () => void;
  onAnother: () => void;
  onDone: () => void;
}) {
  const t = useT();
  if (!result) {
    return (
      <Button size="lg" block loading={adding} disabled={locating} onPress={onSubmit}>
        {t("presence.pins.submit")}
      </Button>
    );
  }
  if (asksAgreement) {
    return (
      <>
        <Button variant="outline" size="lg" disabled={agreeing} onPress={onSkipAgreement}>
          {t("presence.pins.agree.skip")}
        </Button>
        <Button size="lg" loading={agreeing} onPress={onAgree}>
          {t("presence.pins.agree.yes")}
        </Button>
      </>
    );
  }
  const next = pinResultView(result).next;
  if (next === "move" || next === "hours") {
    return (
      <>
        <Button variant="outline" size="lg" disabled={adding} onPress={onBack}>
          {t(next === "move" ? "presence.pins.move.no" : "presence.pins.back")}
        </Button>
        <Button size="lg" loading={adding} onPress={next === "move" ? onMove : onHours}>
          {t(next === "move" ? "presence.pins.move.yes" : "presence.pins.hours.use")}
        </Button>
      </>
    );
  }
  if (next === "chat") {
    return (
      <>
        <Button variant="outline" size="lg" onPress={onBack}>
          {t("presence.pins.back")}
        </Button>
        <Button size="lg" onPress={onChat}>
          {t("screens.chatOnWhatsapp")}
        </Button>
      </>
    );
  }
  return (
    <>
      <Button variant="outline" size="lg" onPress={onAnother}>
        {t("presence.pins.addAnother")}
      </Button>
      <Button size="lg" onPress={onDone}>
        {t("presence.pins.done")}
      </Button>
    </>
  );
}

function PinAnswer({
  result,
  asksAgreement,
  problem,
}: {
  result: AreaPinResult;
  asksAgreement: boolean;
  problem?: string;
}) {
  const t = useT();
  const view = pinResultView(result);
  const leaving = result.leaving_area_names;
  return (
    <View className="gap-3" accessibilityLiveRegion="polite">
      <Text className="text-base font-bold text-text">{t(view.title, view.params)}</Text>
      <Text className="text-sm text-text-secondary">{t(view.message, view.params)}</Text>
      {view.next === "move" && leaving.length > 0 ? (
        <View className="rounded-card border border-warning-line bg-warning-surface p-3">
          <Text className="text-sm text-warning-text">
            {t("presence.pins.move.leaving", { areas: leaving.join(", ") })}
          </Text>
        </View>
      ) : null}
      {view.next === "hours" ? (
        <View className="rounded-card border border-line bg-surface-sunken p-3">
          <Text className="text-sm font-bold text-text">{t("apply.schedule.preset.fulltime")}</Text>
        </View>
      ) : null}
      {asksAgreement ? (
        <View className="gap-2 rounded-card border border-line bg-surface-sunken p-3">
          <Text className="text-sm font-bold text-text">{t("presence.pins.agree.title")}</Text>
          <Text className="text-sm text-text-secondary">{t("prefs.agree")}</Text>
        </View>
      ) : null}
      {problem ? (
        <Text accessibilityRole="alert" className="text-sm font-semibold text-danger-text">
          {problem}
        </Text>
      ) : null}
    </View>
  );
}

function YourPins({
  pins,
  loading,
  busy,
  onAdd,
  onRemove,
}: {
  pins: AreaPins | undefined;
  loading: boolean;
  busy: boolean;
  onAdd: (pin: string) => void;
  onRemove: (pin: string) => void;
}) {
  const t = useT();
  if (loading) return <Spinner size="sm" />;
  if (!pins || (pins.areas.length === 0 && pins.requests.length === 0)) return null;
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-sm font-bold text-text">
        {t("presence.pins.listTitle")}
      </Text>
      {pins.areas.map((area) => (
        <View key={area.service_area_id} className="flex-row flex-wrap items-center gap-3 rounded-card border border-line p-3">
          <MapPin size={18} color={COLOR_TOKENS.textMuted} />
          <Text className="min-w-0 flex-1 text-sm font-bold text-text">{area.name}</Text>
          <Badge tone="success">{t("presence.pins.status.working")}</Badge>
        </View>
      ))}
      {pins.requests.map((row) => (
        <View key={row.id} className="gap-3 rounded-card border border-line p-3">
          <View className="flex-row flex-wrap items-center gap-3">
            <MapPin size={18} color={COLOR_TOKENS.textMuted} />
            <View className="min-w-0 flex-1">
              <Text className="text-sm font-bold text-text">{row.postal_code}</Text>
              {row.place ? <Text className="text-sm text-text-secondary">{row.place}</Text> : null}
            </View>
            {row.status === "READY" ? null : (
              <Badge tone={row.status === "AREA_FULL" ? "warning" : "neutral"}>{t(pinRequestStatus(row.status))}</Badge>
            )}
          </View>
          <View className="flex-row flex-wrap gap-2">
            {row.status === "READY" ? (
              <Button disabled={busy} onPress={() => onAdd(row.postal_code)}>
                {t("presence.pins.addNow")}
              </Button>
            ) : null}
            <Button
              variant="outline"
              disabled={busy}
              accessibilityLabel={t("presence.pins.removeLabel", { pin: row.postal_code })}
              onPress={() => onRemove(row.postal_code)}
            >
              {t("presence.pins.remove")}
            </Button>
          </View>
        </View>
      ))}
    </View>
  );
}
