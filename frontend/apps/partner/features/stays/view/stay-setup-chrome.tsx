"use client";

import { Button, useT } from "@vsolve/ui";
import { UserCircle2 } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import {
  StepDock,
  StepListSheet,
  StepShell,
  StepTopBar,
  stepHeaderIconClass,
  type StepListItem,
} from "@/features/session/view/step-shell";

import type { StayProperty } from "../queries";
import { FLOW_STEPS, FLOW_STEP_LABEL, flowPosition, savedStepDone, type FlowStep } from "./setup-status";

/** How one page of the flow appears in the step list. */
export type StayStepAccess = {
  done: boolean;
  /** Opens the page; omitted when it cannot be opened from here yet. */
  open?: () => void;
  /** Saved and fixed, like the type of a property that exists. */
  locked?: boolean;
};

/** The step list for a saved property: its type is fixed, every other page opens. */
export function savedPropertyAccess(
  property: StayProperty,
  open: (step: Exclude<FlowStep, "type">) => void,
): (step: FlowStep) => StayStepAccess {
  return (step) =>
    step === "type" ? { done: true, locked: true } : { done: savedStepDone(property, step), open: () => open(step) };
}

/**
 * Listing a stay property in Partner registration's frame: a fixed header with one step back,
 * "Step n of 9" and the step list, one column, and the actions pinned to the bottom.
 */
export function StaySetupChrome({
  step,
  onBack,
  access,
  wide = false,
  children,
}: {
  /** The page on screen; `null` once the listing is published. */
  step: FlowStep | null;
  onBack: () => void;
  access: (step: FlowStep) => StayStepAccess;
  wide?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const [stepsOpen, setStepsOpen] = useState(false);

  const items: StepListItem[] = FLOW_STEPS.map((flowStep) => {
    const state = access(flowStep);
    const current = flowStep === step;
    return {
      key: flowStep,
      label: t(FLOW_STEP_LABEL[flowStep]),
      description: current
        ? t("stays.setup.sheet.here")
        : state.locked
          ? t("stays.setup.sheet.locked")
          : state.done
            ? t("common.done")
            : flowStep === "visits"
              ? t("stays.setup.sheet.optional")
              : t("stays.setup.sheet.todo"),
      state: state.done ? "done" : flowStep === "visits" ? "optional" : "todo",
      current,
      onSelect: current || state.locked ? undefined : state.open,
    };
  });

  return (
    <StepShell
      wide={wide}
      header={
        <>
          <StepTopBar
            back={{ label: t("stays.setup.back"), onClick: onBack }}
            home={{ href: "/stays", label: t("stays.setup.home") }}
            stepText={step ? t("stays.setup.stepCount", { n: flowPosition(step), total: FLOW_STEPS.length }) : null}
            steps={{ label: t("stays.setup.sheet.open"), onOpen: () => setStepsOpen(true) }}
            actions={
              <Link href="/me" aria-label={t("common.account")} className={stepHeaderIconClass}>
                <UserCircle2 size={22} strokeWidth={1.7} aria-hidden />
              </Link>
            }
          />
          <StepListSheet open={stepsOpen} onOpenChange={setStepsOpen} title={t("stays.setup.sheet.title")} items={items} />
        </>
      }
    >
      {children}
    </StepShell>
  );
}

/** One page's card: the question as its heading, then the answers. */
export function StayStepPage({
  title,
  description,
  aside,
  children,
}: {
  title: string;
  description?: string;
  /** Beside the heading, such as the listing's status badge. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-6 rounded-card border border-line bg-surface p-4 shadow-xs sm:p-8">
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold tracking-tight text-text sm:text-2xl">{title}</h1>
          {aside}
        </div>
        {description ? <p className="text-sm leading-relaxed text-text-secondary">{description}</p> : null}
      </header>
      {children}
    </section>
  );
}

/**
 * The bottom bar: Back beside the one main action, as in registration.
 *
 * `form` points the main button at a `<form>` on the page, so Enter in a field and the button
 * do the same thing even though the bar sits outside the form.
 */
export function StayStepDock({
  onBack,
  primary,
  error,
  children,
}: {
  onBack: () => void;
  primary: {
    label: string;
    form?: string;
    onClick?: () => void;
    disabled?: boolean;
    loading?: boolean;
    loadingLabel?: string;
  } | null;
  error?: string | null;
  /** Above the buttons, such as "Skip for now". */
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <StepDock>
      {error ? (
        <p role="alert" className="text-[0.8125rem] font-semibold text-danger-text">
          {error}
        </p>
      ) : null}
      {children}
      <div className="flex items-center gap-2 sm:gap-2.5">
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="shrink-0 justify-center px-4 text-sm font-bold sm:px-5"
          disabled={primary?.loading}
          onClick={onBack}
        >
          {t("stays.setup.back")}
        </Button>
        {primary ? (
          <Button
            type={primary.form ? "submit" : "button"}
            form={primary.form}
            size="lg"
            block
            disabled={primary.disabled}
            loading={primary.loading}
            loadingLabel={primary.loadingLabel}
            onClick={primary.onClick}
            className="flex-1 text-center text-sm font-bold shadow-md sm:text-base"
          >
            {primary.label}
          </Button>
        ) : null}
      </div>
    </StepDock>
  );
}
