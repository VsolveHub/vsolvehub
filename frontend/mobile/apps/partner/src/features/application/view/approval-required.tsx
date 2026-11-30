// Ported from frontend/apps/partner/features/application/view/approval-required.tsx
import { Card, Text, useT } from "@vsolve/mobile-ui";
import { Link } from "expo-router";

export function ApprovalRequired({ detail }: { detail: string }) {
  const t = useT();
  return (
    <Card className="p-5">
      <Text className="text-base font-bold text-text">{t("apply.approvalRequired.heading")}</Text>
      <Text className="mt-2 text-sm leading-6 text-text-secondary">{detail}</Text>
      <Link href="/apply" className="mt-4 font-semibold text-info-text">
        {t("apply.approvalRequired.cta")}
      </Link>
    </Card>
  );
}
