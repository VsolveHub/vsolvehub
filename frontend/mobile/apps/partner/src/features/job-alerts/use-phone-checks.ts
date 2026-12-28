import { pushPermission } from "@vsolve/mobile-core";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";

import { jobAlertChecks, type JobAlertCheck, type PushPermissionState } from "./model/checks";
import { needsAutostart, needsBackgroundPopups, readPhoneStatus, type JobAlertPhoneStatus } from "./native";

/**
 * This phone's job-alert checks, read now and again every time the app comes back to the front
 * (the Partner has just been to a settings page and fixed something, or a battery saver switched
 * itself on in the meantime). Asks the Partner nothing.
 */
export function usePhoneJobAlertChecks(): {
  readonly checks: readonly JobAlertCheck[] | null;
  readonly phone: JobAlertPhoneStatus | null;
  readonly refresh: () => void;
} {
  const [state, setState] = useState<{ checks: JobAlertCheck[]; phone: JobAlertPhoneStatus | null } | null>(null);

  const refresh = useCallback(() => {
    void (async () => {
      const permission = (await pushPermission()) as PushPermissionState;
      const phone = readPhoneStatus();
      setState({
        phone,
        checks: jobAlertChecks({
          permission,
          phone,
          autostartPhone: phone !== null && needsAutostart(phone.manufacturer),
          popupPhone: phone !== null && needsBackgroundPopups(phone.manufacturer),
        }),
      });
    })();
  }, []);

  useEffect(() => {
    refresh();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  return { checks: state?.checks ?? null, phone: state?.phone ?? null, refresh };
}
