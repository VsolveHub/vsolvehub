import type { MobileOtpFlow } from "@vsolve/mobile-core";
import { render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { CARD_MAX_WIDTH } from "../model/login-layout";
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
} as unknown as MobileOtpFlow;

function renderAt(width: number, height: number) {
  Object.assign(mockWindow, { width, height });
  return render(<MobileLogin flow={flow} onHelp={jest.fn()} />);
}

function cardMaxWidth(view: Awaited<ReturnType<typeof renderAt>>): unknown {
  return StyleSheet.flatten(view.getByTestId("login-card").props.style).maxWidth;
}

describe("MobileLogin on different screens", () => {
  it("shows the photo and a full-width sheet on an everyday phone", async () => {
    const view = await renderAt(360, 800);

    expect(view.getByTestId("login-hero")).toBeTruthy();
    expect(cardMaxWidth(view)).toBeUndefined();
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
