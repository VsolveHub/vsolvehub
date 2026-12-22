import { FluidType } from "@vsolve/mobile-ui";
import { Stack } from "expo-router";
import { useCallback } from "react";
import { useWindowDimensions } from "react-native";

import { rideTextSize, titleSize } from "@/features/rides/fluid-type";

export default function RidesLayout() {
  // Every Rides screen's text follows the screen's width, as the preview's (docs/rides-v3/DECISIONS.md V24).
  const { width } = useWindowDimensions();
  const size = useCallback((points: number) => rideTextSize(points, width), [width]);
  return (
    <FluidType size={size}>
      <Stack
        screenOptions={{
          headerShown: true,
          headerTitle: "Rides",
          headerBackTitle: "Back",
          headerTitleStyle: { fontSize: titleSize(width) },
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
          // The Pick up & Drop home draws its own header, as the preview does.
          options={{
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="choose-ride"
          options={{
            headerTitle: "Choose your ride",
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
            headerTitle: "Your bookings",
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
    </FluidType>
  );
}
