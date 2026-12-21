"use client";

import { Badge, Button, Dialog, Field, Input, Spinner, buttonStyles, useT } from "@vsolve/ui";
import { LocateFixed, MapPin, MessageCircle } from "lucide-react";
import { useState } from "react";
import { MAX_REQUESTED_PINS } from "@vsolve/query/partner-areas";
import {
  pinErrorKey,
  pinRequestStatus,
  pinResultView,
  useAddAreaPin,
  useAreaPins,
  useRemoveAreaPin,
  type AreaPinResult,
} from "@vsolve/query/partner-area-pins";
import { getApiClient } from "@/lib/api/browser";
import { usePartnerProfile, useUpdatePartnerProfile } from "@/features/profile/queries";

function currentPosition() {
  return new Promise<GeolocationCoordinates>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("unsupported"));
    navigator.geolocation.getCurrentPosition(({ coords }) => resolve(coords), reject, {
      enableHighAccuracy: true,
      maximumAge: 30_000,
      timeout: 15_000,
    });
  });
}

/**
 * "Add PIN code" from Home (contract 1.162.0). The Partner types a PIN or uses their location;
 * the server adds an open area at once, saves an uncovered PIN for Operations, or asks one more
 * thing (a far PIN, or hours when they have none). The same flow as the app's sheet.
 */
export function AddPinDialog({
  open,
  onOpenChange,
  chatHref,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chatHref: string;
}) {
  const t = useT();
  const flow = useAddAreaPin(getApiClient, currentPosition);
  const pins = useAreaPins(getApiClient, { enabled: open });
  const remove = useRemoveAreaPin(getApiClient);
  const profile = usePartnerProfile();
  const agree = useUpdatePartnerProfile();
  const [agreement, setAgreement] = useState<"asked" | "done">("asked");

  function close(next: boolean) {
    if (!next) {
      flow.reset();
      agree.reset();
      setAgreement("asked");
    }
    onOpenChange(next);
  }
  function another() {
    flow.reset();
    agree.reset();
    setAgreement("asked");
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

  const chat = (
    <a href={chatHref} target="_blank" rel="noopener noreferrer" className={buttonStyles({ variant: "primary" })}>
      <MessageCircle size={17} aria-hidden /> {t("presence.areas.whatsapp")}
    </a>
  );

  let footer;
  if (!result) {
    footer = (
      <Button variant="primary" loading={flow.adding} disabled={flow.locating} onClick={flow.submit}>
        {t("presence.pins.submit")}
      </Button>
    );
  } else if (asksAgreement) {
    footer = (
      <>
        <Button variant="outline" disabled={agree.isPending} onClick={() => setAgreement("done")}>
          {t("presence.pins.agree.skip")}
        </Button>
        <Button
          variant="primary"
          loading={agree.isPending}
          onClick={() => agree.mutate({ scheduled_consent: true }, { onSuccess: () => setAgreement("done") })}
        >
          {t("presence.pins.agree.yes")}
        </Button>
      </>
    );
  } else {
    const next = pinResultView(result).next;
    footer =
      next === "move" ? (
        <>
          <Button variant="outline" disabled={flow.adding} onClick={flow.back}>
            {t("presence.pins.move.no")}
          </Button>
          <Button variant="primary" loading={flow.adding} onClick={flow.confirmMove}>
            {t("presence.pins.move.yes")}
          </Button>
        </>
      ) : next === "hours" ? (
        <>
          <Button variant="outline" disabled={flow.adding} onClick={flow.back}>
            {t("presence.pins.back")}
          </Button>
          <Button variant="primary" loading={flow.adding} onClick={flow.confirmHours}>
            {t("presence.pins.hours.use")}
          </Button>
        </>
      ) : next === "chat" ? (
        <>
          <Button variant="outline" onClick={flow.back}>
            {t("presence.pins.back")}
          </Button>
          {chat}
        </>
      ) : (
        <>
          <Button variant="outline" onClick={another}>
            {t("presence.pins.addAnother")}
          </Button>
          <Button variant="primary" onClick={() => close(false)}>
            {t("presence.pins.done")}
          </Button>
        </>
      );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={t("presence.pins.title")}
      description={result ? undefined : t("presence.pins.description")}
      footer={footer}
    >
      {result ? (
        <PinAnswer
          result={result}
          asksAgreement={asksAgreement}
          agreeError={agree.isError ? t("presence.pins.failed") : undefined}
          retryError={error}
        />
      ) : (
        <div className="flex flex-col gap-4 py-2">
          <Field label={t("presence.pins.label")} error={error} showOptional={false}>
            <Input
              value={flow.pin}
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={6}
              placeholder="480107"
              onChange={(event) => flow.setPin(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") flow.submit();
              }}
            />
          </Field>
          <Button
            variant="outline"
            icon={<LocateFixed size={18} aria-hidden />}
            loading={flow.locating}
            disabled={flow.adding}
            onClick={flow.locate}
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
        </div>
      )}
    </Dialog>
  );
}

function PinAnswer({
  result,
  asksAgreement,
  agreeError,
  retryError,
}: {
  result: AreaPinResult;
  asksAgreement: boolean;
  agreeError?: string;
  retryError?: string;
}) {
  const t = useT();
  const view = pinResultView(result);
  const leaving = result.leaving_area_names;
  return (
    <div className="flex flex-col gap-3 py-2" role="status">
      <p className="text-base font-bold text-navy-900">{t(view.title, view.params)}</p>
      <p className="text-sm leading-6 text-text-secondary">{t(view.message, view.params)}</p>
      {view.next === "move" && leaving.length > 0 ? (
        <p className="rounded-card border border-warning-line bg-warning-surface p-3 text-sm leading-6 text-warning-text">
          {t("presence.pins.move.leaving", { areas: leaving.join(", ") })}
        </p>
      ) : null}
      {view.next === "hours" ? (
        <p className="rounded-card border border-line bg-surface-sunken p-3 text-sm font-bold text-navy-900">
          {t("apply.schedule.preset.fulltime")}
        </p>
      ) : null}
      {asksAgreement ? (
        <div className="flex flex-col gap-2 rounded-card border border-line bg-surface-sunken p-3">
          <p className="text-sm font-bold text-navy-900">{t("presence.pins.agree.title")}</p>
          <p className="text-sm leading-6 text-text-secondary">{t("prefs.agree")}</p>
        </div>
      ) : null}
      {agreeError ?? retryError ? (
        <p role="alert" className="text-sm font-semibold text-danger-text">
          {agreeError ?? retryError}
        </p>
      ) : null}
    </div>
  );
}

function YourPins({
  pins,
  loading,
  busy,
  onAdd,
  onRemove,
}: {
  pins: ReturnType<typeof useAreaPins>["data"];
  loading: boolean;
  busy: boolean;
  onAdd: (pin: string) => void;
  onRemove: (pin: string) => void;
}) {
  const t = useT();
  if (loading) return <Spinner size="sm" />;
  if (!pins || (pins.areas.length === 0 && pins.requests.length === 0)) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-bold text-navy-900">{t("presence.pins.listTitle")}</h3>
      <ul className="flex flex-col gap-2">
        {pins.areas.map((area) => (
          <li key={area.service_area_id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3">
            <MapPin className="h-4 w-4 shrink-0 text-signal-600" aria-hidden />
            <span className="min-w-0 flex-1 text-sm font-bold text-navy-900">{area.name}</span>
            <Badge tone="success">{t("presence.pins.status.working")}</Badge>
          </li>
        ))}
        {pins.requests.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3">
            <MapPin className="h-4 w-4 shrink-0 text-text-muted" aria-hidden />
            <span className="min-w-0 flex-1 text-sm">
              <span className="block font-bold text-navy-900">{row.postal_code}</span>
              {row.place ? <span className="block text-text-secondary">{row.place}</span> : null}
            </span>
            {row.status === "READY" ? (
              <Button variant="primary" disabled={busy} onClick={() => onAdd(row.postal_code)}>
                {t("presence.pins.addNow")}
              </Button>
            ) : (
              <Badge tone={row.status === "AREA_FULL" ? "warning" : "neutral"}>{t(pinRequestStatus(row.status))}</Badge>
            )}
            <Button
              variant="ghost"
              disabled={busy}
              aria-label={t("presence.pins.removeLabel", { pin: row.postal_code })}
              onClick={() => onRemove(row.postal_code)}
            >
              {t("presence.pins.remove")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
