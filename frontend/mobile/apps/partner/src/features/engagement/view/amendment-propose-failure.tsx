// Ported from ProposeFailure in frontend/apps/partner/features/engagement/view/amendment-panel.tsx
import {
  describeError,
  isAmendmentNotActionable,
  isAmendmentRequired,
  isPolicyUnavailable,
} from "@vsolve/query/native";
import { ErrorState, useT } from "@vsolve/mobile-ui";

import type { StageWording } from "../model/engagement-copy";

/** The refusals a change request can genuinely earn, each with its own message. */
export function AmendmentProposeFailure({
  error,
  wording,
}: {
  readonly error: unknown;
  readonly wording: StageWording;
}) {
  const t = useT();
  const presentation = describeError(error, "mutation");

  if (isPolicyUnavailable(error)) {
    return (
      <ErrorState
        title={t("work.amendmentPanel.error.policyUnavailable.title")}
        message={t("work.amendmentPanel.error.policyUnavailable.message")}
        severity="warning"
        reference={presentation.reference}
      />
    );
  }

  if (isAmendmentNotActionable(error)) {
    return (
      <ErrorState
        title={t("work.amendmentPanel.error.notActionable.title")}
        message={t("work.amendmentPanel.error.notActionable.message", { parent: wording.parent })}
        severity="warning"
        reference={presentation.reference}
      />
    );
  }

  if (isAmendmentRequired(error)) {
    return (
      <ErrorState
        title={t("work.amendmentPanel.error.amendmentRequired.title")}
        message={t("work.amendmentPanel.error.amendmentRequired.message", { parent: wording.parent })}
        severity="warning"
        reference={presentation.reference}
      />
    );
  }

  return (
    <ErrorState
      title={presentation.title}
      message={presentation.message}
      severity={presentation.severity}
      reference={presentation.reference}
    />
  );
}
