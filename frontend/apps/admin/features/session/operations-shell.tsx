"use client";

import { hasRole, useAuthGuard, useLogout, useOtpFlow, useSwitchRole } from "@vsolve/query";
import { Button, Card, ErrorState, Logo, OtpForm, Spinner } from "@vsolve/ui";
import { Search } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { getApiClient } from "@/lib/api/browser";

/**
 * The signed-in Operations shell — the only staff console this platform has.
 *
 * ## Why the active role is enforced, not just the grant
 *
 * `IsOperationsUser` and `HasRecentOperationsStepUp` both ask Django which role
 * the session is currently *acting* as, not merely which grants the user holds.
 * Someone with both a Customer and an Operations grant, signed in as Customer,
 * is refused by every Operations endpoint. Rendering the workspace on the grant
 * alone would show a reviewer a console where every action returns 403 — so the
 * guard requires the selected role and offers the switch when that is the only
 * thing missing.
 *
 * That switch used to be the front door rather than a corner: Django picks the
 * alphabetically first grant when a session is created
 * (`create_authenticated_session`), and `verify_login_otp` re-grants `customer`
 * on *every* login, so `customer` sorts before `operations` and **every** staff
 * sign-in landed on a picker.
 *
 * It no longer does. This console is deployed on its own domain, so the domain
 * *is* the role — asking somebody who just signed in to the Operations console
 * which role they meant is asking a question the URL already answered.
 * `useAuthGuard` selects it automatically, and `SwitchToOperations` below is now
 * a genuine fallback for when that switch is refused.
 *
 * ## One role, one shell
 *
 * Refunds used to live behind a separate `finance` role. Nobody was ever granted
 * it, so the money endpoints were unreachable rather than restricted — the gate
 * is now `HasRecentOperationsStepUp`, which keeps the control that mattered (a
 * fresh OTP before money moves) and drops the role that only locked the door on
 * the people who were supposed to walk through it.
 *
 * ## What this shell will not do
 *
 * It never decides authorization itself. `useAuthGuard` reports what Django's
 * session projection says, and Django refuses anything the projection got wrong.
 * A client-side check that permitted more than the server would be a bug; one
 * that permitted less would be a lock-out. This one only picks which honest
 * screen to show.
 */

import { SidebarNavContent } from "./sidebar-nav";
import { MobileDrawer } from "./mobile-drawer";
import { QuickSearchDialog, useQuickSearch } from "./quick-search";
import {
  AccountMenu,
  NotificationBellLink,
  TopBar,
} from "./top-bar";

const OPERATIONS_ROLE = "operations";

function OperationsLogin() {
  // The role asks Django to refuse a number with no Operations grant before any code is sent.
  const flow = useOtpFlow(getApiClient(), { intendedRole: "operations" });

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-16">
      <Card className="w-full max-w-md p-8">
        <Logo className="h-8 w-auto" />
        <h1 className="mt-6 text-2xl font-bold text-text">Operations</h1>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          Staff sign-in. Use the mobile number your access was granted to.
        </p>

        <div className="mt-6">
          <OtpForm
            {...flow}
            heading="Your mobile number"
            headingLevel={2}
            description="We will text you a code. There is no password."
            verifyLabel="Verify and continue"
          />
        </div>
      </Card>
    </main>
  );
}

/**
 * Signed in, holds the grant, but Django has a different role selected.
 *
 * Worth its own screen rather than a generic "forbidden": the person does have
 * access, and one action fixes it. Treating this as a denial is how a reviewer
 * concludes their account is broken — and since every staff login lands here,
 * treating it as rare would be worse still.
 */
function SwitchToOperations() {
  const switchRole = useSwitchRole(getApiClient());
  const logout = useLogout(getApiClient());

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-16">
      <Card className="w-full max-w-md p-8">
        <h1 className="text-xl font-bold text-text">Switch to Operations</h1>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          You are signed in with a different role. Switch to Operations to use
          this console.
        </p>

        {switchRole.isError ? (
          <ErrorState
            inline
            className="mt-4"
            title="We could not switch your role"
            message="Nothing has changed. Try again, or sign in with the account that has Operations access."
          />
        ) : null}

        <div className="mt-6 flex flex-wrap gap-3">
          <Button
            onClick={() => switchRole.mutate(OPERATIONS_ROLE)}
            loading={switchRole.isPending}
            loadingLabel="Switching"
          >
            Switch to Operations
          </Button>
          <Button variant="ghost" onClick={() => logout.mutate()}>
            Sign in as someone else
          </Button>
        </div>
      </Card>
    </main>
  );
}

function NoOperationsAccess({ onSignOut }: { onSignOut: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-16">
      <Card className="w-full max-w-md p-8">
        <h1 className="text-xl font-bold text-text">You do not have access</h1>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          This console is limited to staff with Operations access. If you think
          that is wrong, ask your team lead — access is granted per account, not
          requested here.
        </p>
        <Button variant="outline" className="mt-6" onClick={onSignOut}>
          Sign out
        </Button>
      </Card>
    </main>
  );
}

export function OperationsShell({ children }: { children: ReactNode }) {
  const guard = useAuthGuard(getApiClient(), {
    requiredRoles: [OPERATIONS_ROLE],
    requireActiveRole: true,
  });
  const logout = useLogout(getApiClient());
  const quickSearch = useQuickSearch();

  if (guard.status === "checking") {
    return (
      <main className="flex min-h-screen items-center justify-center gap-2 px-4 text-text-secondary">
        <Spinner size="sm" />
        Checking your access…
      </main>
    );
  }

  if (guard.status === "unauthenticated") return <OperationsLogin />;

  if (guard.status === "error") {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-16">
        <div className="w-full max-w-md">
          <ErrorState
            title="We could not check your access"
            message="Nothing has changed. Check your connection and try again."
            actionLabel="Try again"
            onAction={() => window.location.reload()}
          />
        </div>
      </main>
    );
  }

  if (guard.isSelectingRole) {
    return (
      <main className="flex min-h-screen items-center justify-center gap-2 px-4 text-text-secondary">
        <Spinner size="sm" />
        Opening your console…
      </main>
    );
  }

  if (guard.status === "forbidden") {
    return hasRole(guard.user, OPERATIONS_ROLE) ? (
      <SwitchToOperations />
    ) : (
      <NoOperationsAccess onSignOut={() => logout.mutate()} />
    );
  }

  // The account's own name when it has one; the number otherwise. Never a placeholder person —
  // a made-up name in the header is a name a reviewer will believe.
  const userDisplayName =
    guard.user.display_name || guard.user.full_name || guard.user.phone_number || "Your account";
  const avatarSource =
    guard.user.full_name || guard.user.display_name || guard.user.phone_number || "Your account";
  const roleSubtitle = guard.activeRole === "operations" ? "Operations" : undefined;

  return (
    <div className="min-h-screen bg-canvas lg:flex">
      {/* Phone and tablet: compact bar echoing the desktop search, theme, notifications and account controls. */}
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-line bg-surface px-3 sm:px-4 lg:hidden">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <MobileDrawer>
            <SidebarNavContent />
          </MobileDrawer>
          <Logo className="h-6 w-auto" />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => quickSearch.setOpen(true)}
            aria-label="Find a screen"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-line bg-surface text-text-secondary shadow-2xs transition-colors hover:border-line-strong hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action"
          >
            <Search aria-hidden className="h-4 w-4" />
          </button>
          <NotificationBellLink compact />
          <AccountMenu
            compact
            displayName={userDisplayName}
            avatarSource={avatarSource}
            roleSubtitle={roleSubtitle}
            onSignOut={() => logout.mutate()}
            signingOut={logout.isPending}
          />
        </div>
      </header>

      {/* Desktop: the sidebar runs the full height and carries the brand and the account. */}
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-line bg-surface lg:flex">
        <div className="flex h-16 shrink-0 items-center border-b border-line px-4">
          <Logo className="h-6 w-auto" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <SidebarNavContent />
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line px-3 py-2.5">
          <Link
            href="/operations/profile"
            className="min-w-0 truncate text-xs font-medium text-text-secondary hover:text-text hover:underline"
            title={userDisplayName}
          >
            {userDisplayName}
          </Link>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => logout.mutate()}
            loading={logout.isPending}
            loadingLabel="Signing out"
            className="shrink-0 whitespace-nowrap px-2 text-xs font-normal text-text-secondary hover:text-text"
          >
            Sign out
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          displayName={userDisplayName}
          avatarSource={avatarSource}
          roleSubtitle={roleSubtitle}
          onOpenSearch={() => quickSearch.setOpen(true)}
          onSignOut={() => logout.mutate()}
          signingOut={logout.isPending}
        />
        {/* min-w-0: a wide table scrolls inside its own region instead of widening the page. */}
        <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>

      <QuickSearchDialog open={quickSearch.open} onOpenChange={quickSearch.setOpen} />
    </div>
  );
}
