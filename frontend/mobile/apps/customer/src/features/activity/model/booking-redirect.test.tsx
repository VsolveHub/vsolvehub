import { render, screen } from "@testing-library/react-native";
import LegacyBookings from "../../../../app/(tabs)/bookings";

let mockStatus: string | string[] | undefined;
jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ status: mockStatus }),
  Redirect: ({ href }: { href: string }) => {
    const { Text } = jest.requireActual("react-native");
    return <Text>{href}</Text>;
  },
}));

it.each([
  { status: "past", href: "/activity?status=past" },
  { status: ["cancelled", "past"], href: "/activity?status=cancelled" },
  { status: "unknown", href: "/activity" },
  { status: undefined, href: "/activity" },
])("redirects a legacy bookings link to $href", async ({ status, href }) => {
  mockStatus = status;
  await render(<LegacyBookings />);
  expect(screen.getByText(href)).toBeOnTheScreen();
});
