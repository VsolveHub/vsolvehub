// Ported from frontend/apps/partner/features/session/partner-shell.tsx (the header's Sign out)
import { useMobileLogout } from "@vsolve/mobile-core";
import { Spinner, Text, cn, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable } from "react-native";

/** The website's ghost "Sign Out" button in the top bar; white on the dark work Home. */
export function HeaderSignOut({ dark = false }: { dark?: boolean }) {
  const t = useT();
  const logout = useMobileLogout();
  const [signingOut, setSigningOut] = useState(false);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={signingOut ? t("common.signingOut") : t("common.signOut")}
      accessibilityState={{ disabled: signingOut, busy: signingOut }}
      disabled={signingOut}
      onPress={() => {
        setSigningOut(true);
        void logout().finally(() => setSigningOut(false));
      }}
      className={cn(
        "min-h-10 flex-row items-center justify-center gap-2 rounded-control px-3",
        dark ? "active:bg-white/10" : "active:bg-surface-hover",
      )}
    >
      {signingOut ? <Spinner size="sm" /> : null}
      <Text className={cn("text-sm font-semibold", dark ? "text-white" : "text-text")}>
        {signingOut ? t("common.signingOut") : t("common.signOut")}
      </Text>
    </Pressable>
  );
}
