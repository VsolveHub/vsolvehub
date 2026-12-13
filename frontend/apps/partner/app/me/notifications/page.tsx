import type { Metadata } from "next";

import { PartnerShell } from "@/features/session/partner-shell";
import { PartnerPushPreferencesCard } from "@/features/notifications/view/partner-push-preferences";
import { PartnerWhatsAppUpdatesCard } from "@/features/notifications/view/partner-whatsapp-updates";
import { Bell, ChevronLeft } from "lucide-react";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Notification settings",
  robots: { index: false, follow: false },
};

export default function NotificationSettingsPage() {
  return (
    <PartnerShell requirePartnerRole>
      <main className="min-h-[calc(100dvh-9rem)] bg-canvas px-4 pb-24 pt-4 lg:mx-auto lg:min-h-[calc(100dvh-5rem)] lg:w-full lg:max-w-3xl lg:px-8 lg:pb-12">
        <Link
          href="/me"
          className="inline-flex min-h-10 items-center gap-1 rounded-lg pr-2 text-sm font-semibold text-text-secondary hover:text-navy-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
          Me
        </Link>

        <header className="mt-3 rounded-2xl border border-line bg-surface p-4 shadow-xs sm:p-5">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-orange-100 bg-orange-50 text-orange-600">
              <Bell className="h-5 w-5" aria-hidden />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-bold tracking-tight text-navy-900 sm:text-2xl">Notification settings</h1>
              <p className="mt-1 text-sm leading-5 text-text-secondary">
                Choose the alerts you want to receive.
              </p>
            </div>
          </div>
        </header>

        <section className="mt-5" aria-labelledby="alert-types-heading">
          <div className="mb-2 px-1">
            <h2 id="alert-types-heading" className="text-sm font-bold text-navy-900">Alert types</h2>
            <p className="mt-0.5 text-xs text-text-secondary">Manage alerts delivered by this browser</p>
          </div>
          <PartnerPushPreferencesCard />
        </section>

        {process.env.NEXT_PUBLIC_WHATSAPP_UPDATES_ENABLED === "true" ? (
          <section className="mt-6" aria-label="WhatsApp notification preferences">
            <PartnerWhatsAppUpdatesCard />
          </section>
        ) : null}
      </main>
    </PartnerShell>
  );
}
