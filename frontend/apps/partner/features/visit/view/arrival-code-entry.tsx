"use client";

import { codeAttemptsRemaining, isWrongJobCode } from "@vsolve/api-client";
import { describeError } from "@vsolve/query";
import { Button, cn, useT } from "@vsolve/ui";
import { useEffect, useState, type FormEvent } from "react";

import { CodeInput, wrongCodeMessage } from "@/components/code-input";

/**
 * The code the customer reads out, typed in on the vendor's own phone.
 *
 * ## Why this is the primary way to start a visit
 *
 * Arrival used to be a button either party could press from anywhere, which
 * proved nothing — and the A5 plan is money the customer already paid for
 * somebody to travel, so "did they turn up" is a financial question. The code
 * only moves between two people standing together, and that is the whole point
 * of it. There is no tap-only bypass: the code is the proof that both people
 * are at the site together.
 *
 * ## Why it is not the shared `OtpForm`
 *
 * That component is the login flow: a phone step, a resend timer, a change-number
 * affordance and an authenticated phase. None of it applies here. The vendor
 * requests nothing — the customer holds the code — so the only thing this needs
 * is the code boxes and one button.
 *
 * ## Why the boxes clear on a wrong code
 *
 * The code is four digits and the boxes submit on the last one. Left in place, a
 * wrong code would be resubmitted by the first digit the vendor changed, spending
 * a try before they had finished correcting it. Clearing makes the next attempt a
 * deliberate four taps, and the message says how many tries are left.
 */

export interface ArrivalCodeEntryProps {
  onSubmit: (code: string) => void;
  isSubmitting: boolean;
  /** The last attempt's failure, as the mutation reported it. */
  error?: unknown;
  /** The visit's own `arrival_code_length`: draw exactly that many boxes. */
  codeLength: number;
  /**
   * Help text under the boxes.
   *
   * Overridable because the caller may already have named the customer in its
   * own heading, and the default then says "ask the customer" directly beneath
   * "Ask Anthapu" — one instruction, printed twice, in two registers.
   */
  description?: string;
}

export function ArrivalCodeEntry({
  onSubmit,
  isSubmitting,
  error = null,
  codeLength,
  description,
}: ArrivalCodeEntryProps) {
  const t = useT();
  const [code, setCode] = useState("");
  const wrongCode = isWrongJobCode(error);

  useEffect(() => {
    if (wrongCode) setCode("");
  }, [wrongCode, error]);

  function submit(digits: string) {
    if (digits.length !== codeLength || isSubmitting) return;
    onSubmit(digits);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit(code);
  }

  const message = wrongCode
    ? wrongCodeMessage(t, codeAttemptsRemaining(error))
    : error
      ? describeError(error, "mutation").message
      : (description ?? t("visit.arrivalCode.description", { codeLength }));

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <p className="text-sm font-semibold text-text">{t("visit.arrivalCode.label")}</p>
      <CodeInput
        length={codeLength}
        value={code}
        onChange={setCode}
        onComplete={submit}
        invalid={error !== null}
        disabled={isSubmitting}
        label={t("visit.arrivalCode.label")}
        describedBy="arrival-code-message"
        autoFocus
      />
      <p
        id="arrival-code-message"
        role={error !== null ? "alert" : undefined}
        className={cn(
          "text-center text-sm leading-snug",
          error !== null ? "font-semibold text-danger-text" : "text-text-secondary",
        )}
      >
        {message}
      </p>

      {/* Not "I've arrived" any more: the vendor said that on the previous
          screen, and this button does the thing that screen only claimed. */}
      <Button
        type="submit"
        disabled={code.length !== codeLength || isSubmitting}
        loading={isSubmitting}
        loadingLabel={t("visit.arrivalCode.starting")}
      >
        {t("visit.arrivalCode.start")}
      </Button>
    </form>
  );
}
