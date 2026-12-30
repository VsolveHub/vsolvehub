// The Rides stack's header, drawn as every other Pick up & Drop header. The page still says what it
// is called and what sits on each side; this only draws them.
import type { NativeStackHeaderProps } from "expo-router";

import { Header } from "@/features/pickup-drop";

export function StackHeader({ options, route, navigation, back }: NativeStackHeaderProps) {
  const sides = { canGoBack: back !== undefined };
  return (
    <Header
      title={typeof options.headerTitle === "string" ? options.headerTitle : (options.title ?? route.name)}
      left={options.headerLeft?.(sides)}
      onBack={back && options.headerBackVisible !== false ? navigation.goBack : undefined}
      actions={options.headerRight?.(sides)}
    />
  );
}
