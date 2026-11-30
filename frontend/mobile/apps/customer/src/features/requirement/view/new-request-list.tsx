import { AppHeader, COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useCategories, useCategoryServices } from "@/features/catalog/client-queries";

export function NewRequestList() {
  const insets = useSafeAreaInsets();
  const categories = useCategories();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await categories.refetch();
    setRefreshing(false);
  };

  return (
    <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top }}>
      <AppHeader
        title="New request"
        backLabel="Back to Bookings"
        onBack={() => {
          if (router.canGoBack()) {
            router.back();
          } else {
            router.push("/activity");
          }
        }}
      />
      <ScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingTop: 4,
          paddingBottom: Math.max(insets.bottom + 24, 40),
          paddingHorizontal: 16,
        }}
        contentContainerClassName="gap-3"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLOR_TOKENS.action]} tintColor={COLOR_TOKENS.action} />
        }
      >
        <Text className="text-sm text-text-secondary">Describe the work and we will ask professionals to quote.</Text>
        {(categories.data ?? []).map((category) => (
          <CategoryServices key={category.id} slug={category.slug} name={category.name} onOpen={(service) => router.push(`/requests/new/${service}` as never)} />
        ))}
      </ScrollView>
    </View>
  );
}

function CategoryServices({ slug, name, onOpen }: { slug: string; name: string; onOpen: (service: string) => void }) {
  const services = useCategoryServices(slug);
  return (
    <>
      <Text className="text-base font-bold text-text">{name}</Text>
      {(services.data ?? []).map((service) => (
        <Pressable key={service.id} onPress={() => onOpen(service.slug)} className="rounded-card border border-line bg-surface px-4 py-3">
          <Text className="text-base font-semibold text-text">{service.name}</Text>
        </Pressable>
      ))}
    </>
  );
}
