/**
 * The words on `/login`, for the phone layout (`mobile-login.tsx`) and the web layout
 * (`app/login.tsx`) alike.
 *
 * One screen serves both kinds of Partner: a number that already has an application goes to it
 * (or to the workspace once approved), and a new number goes straight into registration
 * (`destinationAfterSignIn` → `/apply`). So the screen invites both, and there is no separate
 * "Register" link: registration needs a signed-in number, so that link could only lead back here.
 * Pre-sign-in screens are English; there is no language choice before signing in.
 */
export const LOGIN_COPY = {
  heading: "Sign in or join",
  intro:
    "Enter your mobile number to continue. Already a Partner? You'll see your account and job " +
    "offers. New to V Solve Hub? You'll go straight to registration.",
  codeHeading: "Enter verification code",
  codeIntro: "Enter the 6-digit code we sent to your phone.",
  verify: "Verify & Continue",
} as const;
