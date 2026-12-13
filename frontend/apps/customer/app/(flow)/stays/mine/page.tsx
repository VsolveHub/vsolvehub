"use client";

import Link from "next/link";
import { useState } from "react";
import { usePagedList } from "@vsolve/query";
import { CalendarClock, MessageSquare, Unlock } from "lucide-react";
import { EmptyState, ErrorState, LoadMore, Skeleton } from "@vsolve/ui";

import { useCustomerSession } from "@/features/session/queries";
import { SignInCard } from "@/features/session/view/sign-in-gate";
import { fetchMyStayEnquiriesPage, fetchMyStayVisitsPage } from "@/features/stays/queries";
import { StayEnquiryCard, StayVisitCard, UnlockedContacts } from "@/features/stays/view";

/** Unlocked owners first, then the enquiry and visit cards from Activity with their actions. */
export default function MyStaysPage() {
  const [tab, setTab] = useState<"unlocked" | "enquiries" | "visits">("unlocked");
  const session = useCustomerSession();
  const enquiries = usePagedList(["my-stay-enquiries"], fetchMyStayEnquiriesPage, { enabled: session.isAuthenticated && tab === "enquiries" });
  const visits = usePagedList(["my-stay-visits"], fetchMyStayVisitsPage, { enabled: session.isAuthenticated && tab === "visits" });
  const active = tab === "visits" ? visits : enquiries;
  const enquiryRows = enquiries.items;
  const visitRows = visits.items;
  const count = tab === "enquiries" ? enquiryRows.length : visitRows.length;

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8 pb-28">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-text">My stays</h1>
        <Link href="/stays" className="inline-flex min-h-11 items-center text-sm font-bold text-text-link">Browse stays</Link>
      </div>
      <div role="tablist" aria-label="My stays" className="grid grid-cols-3 gap-2 rounded-control bg-surface-sunken p-1">
        {(["unlocked", "enquiries", "visits"] as const).map((value) => {
          const Icon = value === "unlocked" ? Unlock : value === "enquiries" ? MessageSquare : CalendarClock;
          const label = value === "unlocked" ? "Unlocked" : value === "enquiries" ? "Enquiries" : "Visits";
          return <button key={value} type="button" role="tab" id={`${value}-tab`} aria-controls="stays-records" aria-selected={tab === value}
            onClick={() => setTab(value)} className={`flex min-h-11 items-center justify-center gap-2 rounded-control px-3 text-sm font-bold ${tab === value ? "bg-surface text-action shadow-xs" : "text-text-secondary"}`}>
            <Icon className="size-4" aria-hidden />{label}
          </button>;
        })}
      </div>
      <div role="tabpanel" id="stays-records" aria-labelledby={`${tab}-tab`} className="space-y-4">
        {session.isResolving ? <Skeleton className="h-40 w-full" /> : session.isUnavailable ? <ErrorState title="Could not check your sign-in" message="Try again to see your stays." actionLabel="Retry" onAction={() => session.refetch()} /> : session.isAnonymous ? (
          <SignInCard title="Sign in to see your stays" message="Your unlocked owners, enquiries and visits appear here." onSignIn={() => { void session.refetch(); }} />
        ) : tab === "unlocked" ? <UnlockedContacts enabled={session.isAuthenticated} />
        : active.error ? <ErrorState title="Could not load your stays" message={active.error.message} actionLabel="Retry" onAction={() => active.refetch()} />
          : active.isLoading ? <Skeleton className="h-40 w-full" />
          : count === 0 ? <EmptyState title={tab === "enquiries" ? "No enquiries yet" : "No visits yet"} description="Find a room and contact its owner." />
          : tab === "enquiries" ? enquiryRows.map((enquiry) => <StayEnquiryCard key={enquiry.id} enquiry={enquiry} />)
          : visitRows.map((visit) => <StayVisitCard key={visit.id} visit={visit} />)}
        {tab !== "unlocked" && count > 0 ? <LoadMore hasMore={active.hasMore} loading={active.loadingMore} onLoadMore={active.loadMore} label="Show more" /> : null}
      </div>
    </main>
  );
}
