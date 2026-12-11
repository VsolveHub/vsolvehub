import { Stack } from "expo-router";

export default function RidesLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerTitle: "Rides",
        headerBackTitle: "Back",
      }}
    >
      <Stack.Screen
        name="index"
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="start"
        options={{
          headerTitle: "Pick up & Drop",
          headerBackTitle: "Back",
        }}
      />
      <Stack.Screen
        name="choose-ride"
        options={{
          headerTitle: "Choose ride",
          headerBackTitle: "Back",
        }}
      />
      <Stack.Screen
        name="parcel"
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="history"
        options={{
          headerTitle: "Your rides",
        }}
      />
      <Stack.Screen
        name="trip/[rideId]"
        options={{
          headerTitle: "Trip details",
        }}
      />
      <Stack.Screen
        name="ride/[rideId]"
        options={{
          headerTitle: "Your ride",
          headerBackVisible: false,
          gestureEnabled: false,
        }}
      />
    </Stack>
  );
}
