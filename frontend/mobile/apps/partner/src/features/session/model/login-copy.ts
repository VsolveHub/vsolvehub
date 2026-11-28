/**
 * The words on `/login`, for the phone layout (`mobile-login.tsx`) and the web layout
 * (`app/login.tsx`) alike.
 *
 * One screen serves both kinds of Partner: a number that already has an application goes to it
 * (or to the workspace once approved), and a new number goes straight into registration
 * (`destinationAfterSignIn` → `/apply`). So the screen invites both, and there is no separate
 * "Register" link: registration needs a signed-in number, so that link could only lead back here.
 *
 * Kept short on purpose: the heading says what to do, one line says who it is for, and the form
 * itself explains the code. Pre-sign-in screens are English; there is no language choice yet.
 */
export const LOGIN_COPY = {
  heading: "Sign in or join",
  intro: "New and existing Partners start here.",
  codeHeading: "Enter verification code",
  codeIntro: "Enter the 6-digit code we sent to your phone.",
  verify: "Verify & Continue",
  help: "Trouble signing in? Get help",
} as const;
