import { Stack } from "expo-router";

/** Every car owner page brings its own header. */
export default function SharedRidesLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
