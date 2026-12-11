"use client";

import { ApiRequestError } from "@vsolve/api-client";
import { useLogout } from "@vsolve/query";
import { Button, useT } from "@vsolve/ui";
import { ArrowLeft, Check, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { useRequestAccountDeletion } from "../queries";
import { getApiClient } from "@/lib/api/browser";

type Step = "warning" | "confirm" | "closed";

/** The same warning, typed confirmation and closure receipt as the Expo screen. */
export function DeleteAccountPanel() {
  const t = useT();
  const router = useRouter();
  const deletion = useRequestAccountDeletion();
  const logout = useLogout(getApiClient());
  const [step, setStep] = useState<Step>("warning");
  const [confirmation, setConfirmation] = useState("");
  const [closedUntil, setClosedUntil] = useState<string | null>(null);
  const submitting = useRef(false);
  const signingOut = useRef(false);
  const confirmingHistory = useRef(false);
  const current = useRef({ step, pending: deletion.isPending });
  const signOut = useCallback(() => {
    if (logout.isPending || signingOut.current) return;
    signingOut.current = true;
    logout.mutate();
  }, [logout]);
  const signOutRef = useRef(signOut);
  useEffect(() => {
    current.current = { step, pending: deletion.isPending };
    signOutRef.current = signOut;
  }, [step, deletion.isPending, signOut]);

  // Confirmation has a same-route history entry, so browser Back steps through this flow.
  useEffect(() => {
    const route = window.location.href;
    const onPopState = () => {
      const state = current.current;
      if (state.pending || submitting.current || state.step === "closed") {
        window.history.pushState(window.history.state, "", route);
        if (state.step === "closed") signOutRef.current();
      } else if (state.step === "confirm") {
        confirmingHistory.current = false;
        setStep("warning");
        setConfirmation("");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const back = () => {
    if (deletion.isPending || submitting.current) return;
    if (step === "closed") { signOut(); return; }
    if (step === "confirm") {
      if (confirmingHistory.current) window.history.back();
      else setStep("warning");
      return;
    }
    if (window.history.length > 1) router.back();
    else router.replace("/me");
  };
  const advance = () => {
    deletion.reset();
    setConfirmation("");
    window.history.pushState(window.history.state, "", window.location.href);
    confirmingHistory.current = true;
    setStep("confirm");
  };
  const submit = () => {
    if (confirmation.trim() !== "DELETE" || deletion.isPending || submitting.current) return;
    submitting.current = true;
    deletion.mutate(undefined, {
      onSuccess: (created) => {
        submitting.current = false;
        setClosedUntil(created.scheduled_for ?? null);
        setStep("closed");
      },
      onError: () => { submitting.current = false; },
    });
  };
  const title = step === "warning" ? t("apply.account.delete.title")
    : step === "confirm" ? t("apply.account.delete.typeTitle") : t("apply.account.delete.closed.title");
  const date = closedUntil ? new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium", timeZone: "Asia/Kolkata",
  }).format(new Date(closedUntil)) : null;

  return <main className="min-h-[calc(100dvh-3.5rem)] bg-surface">
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-surface px-4">
      <button type="button" onClick={back} disabled={deletion.isPending || logout.isPending}
        aria-label={t("shell.focusedHeader.goBack")} className="grid min-h-11 min-w-11 place-items-center rounded-xl disabled:opacity-50">
        <ArrowLeft size={20} aria-hidden />
      </button>
      <p className="text-base font-semibold">{t("apply.account.delete.headerTitle")}</p>
      <span className="w-11" aria-hidden />
    </header>
    <section className="mx-auto flex w-full max-w-[540px] flex-col items-center px-6 pt-9 pb-56" aria-live="polite">
      {step === "closed" ? <div className="relative mb-5 grid size-[130px] place-items-center" aria-hidden>
        {["top-0 left-1/2", "bottom-0 left-1/2", "left-0 top-1/2", "right-0 top-1/2", "top-3 left-3", "top-3 right-3", "bottom-3 left-3", "bottom-3 right-3"].map((position) => <span key={position} className={`absolute size-1.5 rounded-full bg-success-line ${position}`} />)}
        <span className="grid size-20 place-items-center rounded-full border border-success-line bg-success-surface"><Check size={40} strokeWidth={3.2} className="text-success-text" /></span>
      </div> : <div aria-hidden className={`mb-6 grid place-items-center rounded-full border border-danger-line bg-danger-surface ${step === "warning" ? "size-[76px]" : "size-16"}`}>
        <Trash2 size={step === "warning" ? 36 : 30} strokeWidth={2.2} className="text-danger-text" />
      </div>}
      <h1 className="text-center text-2xl font-extrabold tracking-[-0.4px] text-navy-900">{title}</h1>
      <p className="mt-2 px-2 text-center text-[14.5px] leading-[22px] text-text-secondary">
        {step === "warning" ? t("apply.account.delete.subtitle") : step === "confirm" ? t("apply.account.delete.typeBody")
          : date ? t("apply.account.delete.closed.body", { date }) : t("apply.account.delete.closed.bodyNoDate")}
      </p>
      {step === "warning" && <ul className="mt-7 flex w-full flex-col gap-3.5 px-1.5">
        {["signOut", "data", "openWork"].map((key) => <li key={key} className="flex items-center text-[14.5px] font-medium leading-5 text-text-secondary">
          <span aria-hidden className="mr-3 size-1.5 shrink-0 rounded-full bg-danger-text" />{t(`apply.account.delete.bullet.${key}`)}
        </li>)}
      </ul>}
      {step === "confirm" && <div className="mt-7 w-full">
        <label htmlFor="delete-account-confirmation" className="sr-only">{t("apply.account.delete.typeTitle")}</label>
        <input id="delete-account-confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)}
          placeholder="DELETE" autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={deletion.isPending}
          className="w-full rounded-xl border-[1.5px] border-line bg-surface px-4 py-3.5 text-base font-bold text-navy-900 placeholder:text-text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-action" />
        {deletion.isError && <p role="alert" className="mt-3 font-semibold text-danger-text">{t(deletion.error instanceof ApiRequestError && deletion.error.code === "account_deletion_open_work" ? "apply.account.delete.error.openWork" : "apply.account.delete.error.generic")}</p>}
      </div>}
    </section>
    <footer className="fixed inset-x-0 bottom-0 z-30 bg-surface px-6 pt-3 pb-[max(32px,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex w-full max-w-[492px] flex-col gap-3">
        {step === "warning" ? <>
          <Button variant="danger" onClick={advance} className="min-h-[52px] rounded-[14px] text-base font-bold">{t("apply.account.delete.continue")}</Button>
          <Button variant="outline" onClick={back} className="min-h-[52px] rounded-[14px] text-base font-bold">{t("apply.account.delete.keep")}</Button>
        </> : step === "confirm" ? <Button variant="danger" disabled={confirmation.trim() !== "DELETE" || deletion.isPending}
          loading={deletion.isPending} onClick={submit} className="min-h-[52px] rounded-[14px] text-base font-bold disabled:bg-danger-line disabled:text-text-inverse disabled:opacity-70">{t("apply.account.delete.confirm")}</Button>
          : <Button loading={logout.isPending} onClick={signOut} className="min-h-[52px] rounded-[14px] text-base font-bold">{t("apply.account.delete.closed.ok")}</Button>}
      </div>
    </footer>
  </main>;
}
