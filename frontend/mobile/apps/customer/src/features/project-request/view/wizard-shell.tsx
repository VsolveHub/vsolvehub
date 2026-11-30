// Ported from frontend/apps/customer/features/project-request/view/wizard-shell.tsx
import { Button } from "@vsolve/mobile-ui";
import type { ReactElement, ReactNode } from "react";
import type { RefreshControlProps } from "react-native";

import { MobileScreen } from "@/features/booking/view/mobile-screen";

import { StepMeter } from "./parts/step-meter";

/**
 * One step of the project brief: the shared phone shell plus the step meter and the navy action.
 *
 * Navy, not orange: a project brief is the considered path — nothing is dispatched and nothing
 * is charged — so the button matches the flow it belongs to. `canContinue` is the current step's
 * own answer, never the whole brief's.
 */
export interface WizardShellProps {
  title: string;
  /** 1-based. */
  step: number;
  total?: number;
  onBack: () => void;
  onContinue: () => void;
  canContinue: boolean;
  isSaving?: boolean;
  /** Overrides "Continue" on the last step. */
  continueLabel?: string;
  /** One line above the action. Absent on steps where nothing is at stake. */
  reassurance?: string;
  /** A trailing header control, replacing the "n of N" text. */
  headerAction?: ReactNode;
  refreshControl?: ReactElement<RefreshControlProps>;
  children: ReactNode;
}

export function WizardShell({
  title,
  step,
  total = 3,
  onBack,
  onContinue,
  canContinue,
  isSaving = false,
  continueLabel = "Continue",
  reassurance,
  headerAction,
  refreshControl,
  children,
}: WizardShellProps) {
  return (
    <MobileScreen
      title={title}
      onBack={onBack}
      step={headerAction === undefined ? `${step} of ${total}` : undefined}
      headerAction={headerAction}
      meter={<StepMeter step={step} total={total} />}
      reassurance={reassurance}
      refreshControl={refreshControl}
      action={
        <Button
          block
          variant="secondary"
          onPress={onContinue}
          disabled={!canContinue}
          loading={isSaving}
          loadingLabel="Saving"
          className="h-[50px] rounded-[11px]"
        >
          {continueLabel}
        </Button>
      }
    >
      {children}
    </MobileScreen>
  );
}
