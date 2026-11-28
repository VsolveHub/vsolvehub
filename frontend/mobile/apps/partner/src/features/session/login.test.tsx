import { render } from "@testing-library/react-native";

import LoginScreen from "../../../app/login";

const mockFlow = {
  phase: "phone" as "phone" | "code",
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
  expiresInSeconds: null as number | null,
  isExpired: false,
  phoneError: null as string | null,
  codeError: null as string | null,
  failure: null,
  developmentCode: null as string | null,
  codeLength: 6,
};

jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

jest.mock("@/features/application/queries", () => ({
  usePartnerApplication: () => ({ isPending: false, data: undefined, error: null }),
}));

const mockUseMobileOtpFlow = jest.fn((..._args: unknown[]) => mockFlow);

jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (select: (state: { status: string }) => unknown) => select({ status: "signedOut" }),
  useMobileOtpFlow: (...args: unknown[]) => mockUseMobileOtpFlow(...args),
}));

describe("login", () => {
  it("does not ask the server to refuse numbers without a Partner account", async () => {
    // Regression: `intendedRole: "partner"` made Django answer 404 no_account_for_role for any
    // new number. The Partner role only exists after someone starts an application, so a new
    // applicant (who registers by signing in here first) could never get a code.
    mockFlow.phase = "phone";
    await render(<LoginScreen />);
    expect(mockUseMobileOtpFlow).toHaveBeenCalled();
    for (const args of mockUseMobileOtpFlow.mock.calls) {
      expect(args[0] ?? {}).not.toHaveProperty("intendedRole");
    }
  });

  it("renders the phone step", async () => {
    mockFlow.phase = "phone";
    mockFlow.codeError = null;
    const view = await render(<LoginScreen />);
    expect(view.getByText("Sign in or join")).toBeTruthy();
    expect(view.getByText(/New to V Solve Hub\? You'll go straight to registration\./)).toBeTruthy();
    expect(view.getByText("Send code")).toBeTruthy();
  });

  it("renders the phone app sign-in without the website header", async () => {
    mockFlow.phase = "phone";
    mockFlow.codeError = null;
    const view = await render(<LoginScreen />);
    expect(view.queryByText("Join")).toBeNull();
    // Signing in is how a new Partner registers, so there is no separate link that could only
    // lead back to this screen.
    expect(view.queryByText("Register as a new Partner")).toBeNull();
    expect(view.queryByText(/Welcome back/i)).toBeNull();
    expect(view.getByText("Need help with your phone number or OTP?")).toBeTruthy();
  });

  it("renders a phone number error", async () => {
    mockFlow.phase = "phone";
    mockFlow.phoneError = "Enter your 10-digit mobile number.";
    const view = await render(<LoginScreen />);
    expect(view.getByText("Enter your 10-digit mobile number.")).toBeTruthy();
    mockFlow.phoneError = null;
  });

  it("renders a code error", async () => {
    mockFlow.phase = "code";
    mockFlow.codeError = "That code is not right, or it has expired. Check the code, or request a new one.";
    const view = await render(<LoginScreen />);
    expect(view.getByText("That code is not right, or it has expired. Check the code, or request a new one.")).toBeTruthy();
  });
});
