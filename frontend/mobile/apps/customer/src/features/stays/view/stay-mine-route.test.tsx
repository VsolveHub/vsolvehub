import { render, screen } from "@testing-library/react-native";

import { requiresCustomerSignIn } from "@/features/session/navigation";
import MyStaysPage from "../../../../app/(tabs)/stays/mine";

const mockRedirect = jest.fn();

jest.mock("expo-router", () => ({
  Redirect: (props: unknown) => {
    mockRedirect(props);
    return null;
  },
}));
jest.mock("./stay-mine-screen", () => {
  const { Text } = jest.requireActual("react-native");
  return { StayMineScreen: () => <Text>my-stays-screen</Text> };
});

describe("/stays/mine route", () => {
  it("renders the My Stays screen instead of redirecting to Activity", async () => {
    await render(<MyStaysPage />);
    expect(screen.getByText("my-stays-screen")).toBeTruthy();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("is still behind customer sign-in", () => {
    expect(requiresCustomerSignIn("/stays/mine")).toBe(true);
    expect(requiresCustomerSignIn("/stays")).toBe(false);
  });
});
