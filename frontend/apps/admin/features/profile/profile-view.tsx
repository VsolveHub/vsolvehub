"use client";

import { useCurrentSession, useLogout, useSwitchRole } from "@vsolve/query";
import { Badge, Button, Card, ErrorState, PageHeader, Spinner } from "@vsolve/ui";
import { ShieldCheck, UserCheck, Phone, KeyRound, ArrowRightLeft, LogOut } from "lucide-react";

import { getApiClient } from "@/lib/api/browser";

export function ProfileView() {
  const apiClient = getApiClient();
  const sessionQuery = useCurrentSession(apiClient);
  const switchRole = useSwitchRole(apiClient);
  const logout = useLogout(apiClient);

  if (sessionQuery.isPending) {
    return (
      <div className="flex items-center justify-center py-16 text-text-secondary gap-2">
        <Spinner size="sm" />
        Loading profile details…
      </div>
    );
  }

  if (sessionQuery.isError || !sessionQuery.data?.user) {
    return (
      <div className="w-full max-w-md py-8">
        <ErrorState
          title="Could not load operator profile"
          message="We were unable to retrieve your current session information."
          actionLabel="Retry"
          onAction={() => sessionQuery.refetch()}
        />
      </div>
    );
  }

  const user = sessionQuery.data.user;
  const activeRole = sessionQuery.data.active_role ?? "operations";
  const grantedRoles = user.roles ?? ["operations"];
  const otherRoles = grantedRoles.filter((r) => r !== activeRole);

  // The account's own name, else its number — never a placeholder person.
  const displayName = user.display_name || user.full_name || user.phone_number || "Your account";

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader
        title="My profile"
        description="Manage your account access and sign-in information."
      />

      {/* Header Profile Banner */}
      <Card className="p-4 sm:p-6 bg-surface border border-line rounded-card shadow-none flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <div className="h-14 w-14 shrink-0 rounded-full bg-selected-surface flex items-center justify-center text-text-link font-bold text-xl border border-info-line">
            {displayName.charAt(0)}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="break-words text-xl font-bold tracking-tight text-navy-900">{displayName}</h2>

            </div>
            <p className="text-sm text-text-secondary mt-0.5">
              Operations Staff Console • Logged in via Mobile OTP
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => logout.mutate()}
          loading={logout.isPending}
          loadingLabel="Signing out"
          className="text-text-secondary hover:text-text shrink-0"
        >
          <LogOut className="h-4 w-4 mr-2" />
          Sign out
        </Button>
      </Card>

      {/* Main Grid: Details & Security */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
        {/* Account & Role Grants Card */}
        <Card className="min-w-0 p-4 sm:p-6 bg-surface border border-line rounded-card shadow-none space-y-5">
          <div className="flex items-center gap-2 border-b border-line pb-3">
            <UserCheck className="h-5 w-5 text-text-link" />
            <h2 className="text-base font-bold text-text">Account and roles</h2>
          </div>

          <div className="space-y-4 text-sm">
            <div>
              <span className="block text-xs font-semibold text-text-secondary">
                Registered mobile number
              </span>
              <div className="mt-1 flex items-center gap-2 text-text font-medium">
                <Phone className="h-4 w-4 text-text-muted" />
                <span>{user.phone_number || "Not provided"}</span>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-text-secondary">
                Current role
              </span>
              <div className="mt-1.5 flex items-center gap-2">
                <Badge tone="info" className="capitalize font-bold">
                  {activeRole}
                </Badge>
                <span className="text-xs text-text-secondary">
                  Active in this session
                </span>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-text-secondary">
                Available roles
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {grantedRoles.map((role) => (
                  <span
                    key={role}
                    className={[
                      "px-2.5 py-0.5 rounded-full text-xs font-medium border capitalize",
                      role === activeRole
                        ? "bg-selected-surface text-text-link border-info-line font-bold"
                        : "bg-surface-sunken text-text-secondary border-line",
                    ].join(" ")}
                  >
                    {role}
                  </span>
                ))}
              </div>
            </div>

            {otherRoles.length > 0 && (
              <div className="pt-3 border-t border-line">
                <span className="block text-xs font-semibold text-text-secondary mb-2">
                  Switch workspace
                </span>
                <div className="flex flex-wrap gap-2">
                  {otherRoles.map((role) => (
                    <Button
                      key={role}
                      size="sm"
                      variant="outline"
                      onClick={() => switchRole.mutate(role)}
                      loading={switchRole.isPending}
                      loadingLabel="Switching"
                      className="min-h-11 text-xs capitalize"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5 mr-1.5" />
                      Switch to {role}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Security & Session Information Card */}
        <Card className="min-w-0 p-4 sm:p-6 bg-surface border border-line rounded-card shadow-none space-y-5">
          <div className="flex items-center gap-2 border-b border-line pb-3">
            <ShieldCheck className="h-5 w-5 text-text-link" />
            <h2 className="text-base font-bold text-text">Sign-in and security</h2>
          </div>

          <div className="space-y-4 text-sm">
            <div>
              <span className="block text-xs font-semibold text-text-secondary">
                Sign-in method
              </span>
              <div className="mt-1 flex items-center gap-2 text-text font-medium">
                <KeyRound className="h-4 w-4 text-text-muted" />
                <span>One-time code by SMS</span>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-text-secondary">
                Extra verification for sensitive actions
              </span>
              <p className="mt-1 text-xs text-text-secondary leading-relaxed">
                A one-time code is required when approving payouts, refunds and other sensitive actions.
              </p>
            </div>

            <div>
              <span className="block text-xs font-semibold text-text-secondary">
                Account permissions
              </span>
              <div className="mt-1.5 p-3 rounded-md bg-surface-sunken border border-line text-xs text-text-secondary space-y-1">
                <div className="font-semibold text-text">Access follows your assigned role</div>
                <div>Your current role determines which Operations screens and actions you can use.</div>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
