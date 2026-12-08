"use client";

import { ApiRequestError } from "@vsolve/api-client";
import { cn, useT, type Translator } from "@vsolve/ui";
import { CircleHelp } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { NotificationBell } from "@/features/notifications/view/notification-bell";
import {
  StepDock,
  StepListSheet,
  StepShell,
  StepTopBar,
  stepHeaderIconClass,
  useStepDockTarget,
} from "@/features/session/view/step-shell";

import { previousStep, stepProgress, type StepProgress } from "../model/progress";
import { usePartnerApplication, usePartnerAvailability } from "../queries";
import { AccountButton, HelpSheet } from "./account-menu";

/**
 * The chrome for `/apply/*`: one header, one scrolling column, one action bar.
 *
 * The header says where you are ("Step 2 of 5"), gives one step back, and holds the four
 * things a Partner may need on any screen — the step list, help, their notifications and their
 * account. Registration works the same on a phone and on a desktop, so there is one layout: a
 * single column that is comfortable at 360px and simply centred on a wide screen.
 *
 * The frame itself (`StepShell`, `StepTopBar`, `StepDock`) is shared with the other linear
 * flows, such as listing a stay property; this file owns only what registration puts in it.
 */

export { StepMark } from "@/features/session/view/step-shell";

/** Where a step portals its action bar. See `useStepDockTarget`. */
export const useApplyDockTarget = useStepDockTarget;

/** The one bottom action bar every onboarding step uses. */
export const ApplyDock = StepDock;

export function ApplyShell({ children }: { children: ReactNode }) {
  return <StepShell header={<ApplyHeader />}>{children}</StepShell>;
}

function ApplyHeader() {
  const t = useT();
  const router = useRouter();
  const pathname = normalise(usePathname());
  const [stepsOpen, setStepsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const query = usePartnerApplication();
  const availability = usePartnerAvailability();
  // A 404 is "you have not started yet", which is a state and not a failure.
  const isMissing = query.error instanceof ApiRequestError && query.error.status === 404;
  const application = isMissing ? null : (query.data ?? null);
  const track = application?.track ?? null;

  // While the application is with a reviewer there is no path to walk, only a status to read.
  const canWalkSteps = application === null || application.can_edit;
  const steps = stepProgress(application, availability.data);
  const path = steps.filter((step) => step.state !== "waypoint");
  const position = path.findIndex((step) => step.href === pathname);
  // The profile preview is not a step: its way back is the overview, even after sending.
  const back =
    pathname === "/apply/profile"
      ? { href: "/apply", labelKey: "apply.steps.overview" }
      : canWalkSteps
        ? previousStep(pathname, track, application?.employer?.hiring_as)
        : null;

  return (
    <>
      <StepTopBar
        back={
          back !== null
            ? { label: t("apply.shell.backTo", { label: t(back.labelKey) }), onClick: () => router.push(back.href) }
            : null
        }
        home={{ href: "/apply", label: t("apply.steps.overview") }}
        stepText={
          position >= 0 && canWalkSteps ? t("apply.shell.stepOf", { n: position + 1, total: path.length }) : null
        }
        steps={canWalkSteps ? { label: t("apply.shell.stepsButton"), onOpen: () => setStepsOpen(true) } : null}
        actions={
          <>
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label={t("apply.help.title")}
              className={cn(stepHeaderIconClass, "hidden sm:grid")}
            >
              <CircleHelp size={20} aria-hidden />
            </button>
            <NotificationBell workspaceKeys={[]} />
            <AccountButton application={application} onOpenHelp={() => setHelpOpen(true)} />
          </>
        }
      />

      <StepListSheet
        open={stepsOpen}
        onOpenChange={setStepsOpen}
        title={t("apply.shell.sheet.title")}
        items={path.map((step) => {
          const isCurrent = step.href === pathname;
          return {
            key: step.href,
            href: step.href,
            label: t(step.labelKey),
            description: describe(step, isCurrent, t),
            state: step.state,
            current: isCurrent,
          };
        })}
      />
      <HelpSheet open={helpOpen} onOpenChange={setHelpOpen} />
    </>
  );
}

/**
 * The whole path, on demand. Every step is reachable from the sheet: Django accepts a partial
 * application in any order, so the navigation does not pretend there is a lock.
 */
function describe(step: StepProgress, isCurrent: boolean, t: Translator["t"]): string {
  if (step.state === "optional") return t("apply.shell.describe.optional");
  if (step.state === "done") return t("common.done");
  if (isCurrent) return t("apply.shell.describe.current");
  return t("apply.shell.describe.outstanding", { count: step.outstanding });
}

function normalise(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}
