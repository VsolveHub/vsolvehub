import { AppHeader, COLOR_TOKENS, Button, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";


export function DocumentsScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const content = (
    <>

      {/* No document records exist on the server yet: say so plainly instead of
          showing invented "verified" records or a pretend upload. */}
      <View className="items-center rounded-2xl border border-line bg-white p-6 shadow-xs">
        <View className="mb-3 size-12 items-center justify-center rounded-full bg-action-surface">
          <Svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke={COLOR_TOKENS.actionStrong} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <Path d="M14 2v6h6" />
          </Svg>
        </View>
        <Text className="text-center text-base font-bold text-navy-900">No documents yet</Text>
        <Text className="mt-1 max-w-[280px] text-center text-sm leading-relaxed text-text-muted">
          You don&apos;t need to upload any documents to book services. Invoices for completed bookings are on each booking&apos;s receipt.
        </Text>
        <Button onPress={() => router.push("/bookings" as never)} className="mt-4 bg-action px-6">
          View my bookings
        </Button>
      </View>
    </>
  );

  if (embedded) {
    return <View className="gap-5">{content}</View>;
  }

  return (
    <View className="flex-1 bg-warm-50" style={{ paddingTop: Math.max(insets.top, 20) }}>
      <AppHeader
        title="Your documents"
        subtitle="ID and invoice records"
        backLabel="Back to Profile"
        onBack={() => {
          if (router.canGoBack()) {
            router.back();
          } else {
            router.push("/account");
          }
        }}
      />
      <ScrollView
        className="flex-1 bg-warm-50"
        contentContainerClassName="px-4 pb-24 pt-2 gap-4"
        showsVerticalScrollIndicator={false}
      >
        {content}
      </ScrollView>
    </View>
  );
}
