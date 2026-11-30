import type { MobileOtpFlow } from "@vsolve/mobile-core";
import { render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { CARD_MAX_WIDTH, HERO_OVERLAP, loginLayout } from "../model/login-layout";
import { MobileLogin } from "./mobile-login";

/**
 * Sign in or join fits the screen it is on: the photo on phones, no photo when the phone is held
 * sideways, and a centred card instead of a stretched sheet on tablets.
 */

const mockWindow = { width: 360, height: 800, scale: 2, fontScale: 1 };

jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => mockWindow,
}));

const flow = {
  phase: "phone",
  phone: "",
  onPhoneChange: jest.fn(),
  code: "",
  onCodeChange: jest.fn(),
  onRequestCode: jest.fn(),
  onVerifyCode: jest.fn(),
  onResendCode: jest.fn(),
  onChangeNumber: jest.fn(),
  canRequest: false,
  canVerify: false,
  isRequesting: false,
  isVerifying: false,
  resendInSeconds: 0,
  expiresInSeconds: null,
  isExpired: false,
  phoneError: null,
  codeError: null,
  failure: null,
  developmentCode: null,
  codeLength: 6,
  whatsAppUpdates: true,
  setWhatsAppUpdates: jest.fn(),
} as unknown as MobileOtpFlow;

function renderAt(width: number, height: number) {
  Object.assign(mockWindow, { width, height });
  return render(<MobileLogin flow={flow} onHelp={jest.fn()} />);
}

type View = Awaited<ReturnType<typeof renderAt>>;

function cardStyle(view: View) {
  return StyleSheet.flatten(view.getByTestId("login-card").props.style);
}

function cardMaxWidth(view: View): unknown {
  return cardStyle(view).maxWidth;
}

function spaceAboveForm(view: View): unknown {
  return StyleSheet.flatten(view.getByTestId("login-space-above-form").props.style).height;
}

describe("MobileLogin on different screens", () => {
  it("shows the photo and a full-width sheet on an everyday phone", async () => {
    const view = await renderAt(360, 800);

    expect(view.getByTestId("login-hero")).toBeTruthy();
    expect(cardMaxWidth(view)).toBeUndefined();
    // The form starts where the photo ends and the sheet runs to the bottom: no empty band.
    expect(spaceAboveForm(view)).toBe(loginLayout(360, 800).heroHeight - HERO_OVERLAP);
    expect(cardStyle(view).flexGrow).toBe(1);
    expect(view.getByText("Sign in or join")).toBeTruthy();
    expect(view.getByText("New and existing Partners start here.")).toBeTruthy();
  });

  it("leaves the photo out on a phone held sideways, so the form is on screen", async () => {
    const view = await renderAt(800, 360);

    expect(view.queryByTestId("login-hero")).toBeNull();
    expect(view.getByText("Send code")).toBeTruthy();
  });

  it("shows the form as a centred card on a tablet", async () => {
    const view = await renderAt(800, 1280);

    expect(view.getByTestId("login-hero")).toBeTruthy();
    expect(cardMaxWidth(view)).toBe(CARD_MAX_WIDTH);
  });
});
