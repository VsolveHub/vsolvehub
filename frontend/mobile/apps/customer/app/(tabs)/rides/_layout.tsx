import { FluidType, SoftType } from "@vsolve/mobile-ui";
import { Stack } from "expo-router";
import { useCallback } from "react";
import { useWindowDimensions } from "react-native";

import { BelowHeader } from "@/features/rides/below-header";
import { rideTextSize } from "@/features/rides/fluid-type";
import { StackHeader } from "@/features/rides/stack-header";

export default function RidesLayout() {
  // Every Rides screen's text follows the screen's width, as the preview's (docs/rides-v3/DECISIONS.md V24).
  const { width } = useWindowDimensions();
  const size = useCallback((points: number) => rideTextSize(points, width), [width]);
  return (
    <FluidType size={size}>
      <SoftType>
        <Stack
          // Each page starts under its header, also where iOS 26's glass header would cover it.
          screenLayout={({ children }) => <BelowHeader>{children}</BelowHeader>}
          screenOptions={{
            headerShown: true,
            headerTitle: "Rides",
            headerBackTitle: "Back",
            // The same header as the rest of Pick up & Drop; each page still names its title and actions.
            header: (props) => <StackHeader {...props} />,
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
            name="outstation"
            // Outstation draws its own headers, as its preview does.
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
      </SoftType>
    </FluidType>
  );
}
