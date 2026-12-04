import { render, userEvent } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { UpdateRequiredScreen, type UpdateRequiredScreenProps } from "./update-required";

const PHONE = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, left: 0, right: 0, bottom: 16 },
};

function renderScreen(overrides: Partial<UpdateRequiredScreenProps> = {}) {
  const props: UpdateRequiredScreenProps = {
    title: "Update V Solve Hub",
    message: "This version is out of date and can't be used any more.",
    reassurance: "Your account, bookings and payments stay as they are.",
    installedLabel: "This version",
    installedVersion: "1.0.0",
    newestLabel: "Latest version",
    newestVersion: "1.1.0",
    updateLabel: "Update on Google Play",
    onUpdate: jest.fn().mockResolvedValue(true),
    storeUnavailableMessage: "Google Play didn't open.",
    ...overrides,
  };
  return render(
    <SafeAreaProvider initialMetrics={PHONE}>
      <UpdateRequiredScreen {...props} />
    </SafeAreaProvider>,
  );
}

describe("UpdateRequiredScreen", () => {
  it("says what to do, what stays safe, and which versions are involved", async () => {
    const view = await renderScreen();

    expect(view.getByRole("header", { name: "Update V Solve Hub" })).toBeTruthy();
    expect(view.getByText("Your account, bookings and payments stay as they are.")).toBeTruthy();
    expect(view.getByLabelText("This version 1.0.0")).toBeTruthy();
    expect(view.getByLabelText("Latest version 1.1.0")).toBeTruthy();
  });

  it("leaves the newest version out when it is not known", async () => {
    const view = await renderScreen({ newestVersion: "" });

    expect(view.queryByText("Latest version")).toBeNull();
  });

  it("opens the store from the main button", async () => {
    const onUpdate = jest.fn().mockResolvedValue(true);
    const user = userEvent.setup();
    const view = await renderScreen({ onUpdate });

    await user.press(view.getByRole("button", { name: "Update on Google Play" }));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(view.queryByText("Google Play didn't open.")).toBeNull();
  });

  it("says so when the store did not open", async () => {
    const user = userEvent.setup();
    const view = await renderScreen({ onUpdate: jest.fn().mockResolvedValue(false) });

    await user.press(view.getByRole("button", { name: "Update on Google Play" }));

    expect(await view.findByText("Google Play didn't open.")).toBeTruthy();
  });

  it("offers the other ways forward as links", async () => {
    const website = jest.fn();
    const user = userEvent.setup();
    const view = await renderScreen({
      links: [
        { label: "Use the website instead", onPress: website },
        { label: "Need help? Chat with us on WhatsApp", onPress: jest.fn() },
      ],
    });

    await user.press(view.getByRole("link", { name: "Use the website instead" }));

    expect(website).toHaveBeenCalledTimes(1);
    expect(view.getByRole("link", { name: "Need help? Chat with us on WhatsApp" })).toBeTruthy();
  });
});
