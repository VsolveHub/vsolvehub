import { Text, Button } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { FileText } from "lucide-react-native";
import { View } from "react-native";

import { AccountCard } from "./account-kit";
import { AccountPageShell, AccountSection } from "./account-page-shell";
import { SITE_COLORS } from "@/lib/site-colors";

/**
 * Your documents, in the website's frame. The website lists sample "verified" records and an
 * upload that nothing on the server backs; no document records exist yet, so this says so
 * plainly instead of showing invented verifications.
 */
export function DocumentsScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const router = useRouter();

  const section = (
    <AccountSection
      title="Your verified documents"
      description="Identity credentials, address proofs, and service invoices."
      collapseHeaderOnMobile
    >
      <AccountCard className="items-center p-8">
        <View className="size-12 items-center justify-center rounded-full bg-orange-50">
          <FileText size={22} color={SITE_COLORS.accent} />
        </View>
        <Text className="mt-3 text-center text-base font-bold text-navy-900">No documents yet</Text>
        <Text className="mt-1 max-w-[280px] text-center text-sm leading-relaxed text-text-muted">
          You don&apos;t need to upload any documents to book services. Invoices for completed bookings are on each
          booking&apos;s receipt.
        </Text>
        <Button onPress={() => router.push("/bookings" as never)} className="mt-4 bg-action px-6">
          View my bookings
        </Button>
      </AccountCard>
    </AccountSection>
  );

  if (embedded) return section;
  return <AccountPageShell activeTab="documents">{section}</AccountPageShell>;
}
