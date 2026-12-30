import { Stack } from "expo-router";

/** Every Outstation page brings its own header. */
export default function OutstationLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
