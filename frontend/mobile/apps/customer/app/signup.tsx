// Ported from frontend/apps/customer/app/signup/page.tsx
import { Redirect, useLocalSearchParams } from "expo-router";

export default function SignupRoute() {
  const { ref } = useLocalSearchParams<{ ref?: string | string[] }>();
  const raw = Array.isArray(ref) ? ref[0] : ref;
  const code = (raw ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
  return <Redirect href={code ? { pathname: "/login", params: { ref: code } } : "/login"} />;
}
