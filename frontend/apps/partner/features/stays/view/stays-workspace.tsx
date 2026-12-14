"use client";

import { useQuery } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { EmptyState, buttonStyles, useT } from "@vsolve/ui";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import {
  fetchPartnerStayProperties,
  fetchStayTaxonomy,
  stayPropertyTypes,
  type StayTaxonomyVariant,
} from "@/features/stays/queries";
import { useStaySections } from "@/features/stays/view/stay-sections";
import { SectionNav } from "@/features/workspace/view/section-nav";

import { PlanPanel, PlanStrip } from "./plan-panel";
import { PlanPayments } from "./plan-payments";
import { PropertyCard } from "./property-card";
import { StaySummaryCards } from "./stay-summary-cards";

/**
 * A host's properties, each with its rooms, details, photos and visibility on its own card.
 *
 * Adding a property is its own flow at `/stays/new`, one page per step in registration's frame:
 * type, name and area, about the place, what's there, photos → floors, room types and rooms,
 * visiting hours → publish. Operations checks only a host's first listing; later ones go live at
 * once. Pausing hides a property without losing anything, and archiving tucks it away — nothing
 * here deletes data.
 */
const TABS = ["properties", "plan", "payments"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = {
  properties: "stays.workspace.tabProperties",
  plan: "stays.workspace.tabPlan",
  payments: "stays.workspace.tabPayments",
};

export function PartnerStaysWorkspace() {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const requested = search?.get("tab");
  const tab: Tab = TABS.includes(requested as Tab) ? (requested as Tab) : "properties";
  const openTab = (next: Tab) =>
    router.replace(next === "properties" ? pathname : `${pathname}?tab=${next}`, { scroll: false });
  const sections = useStaySections();
  const [showArchived, setShowArchived] = useState(false);

  const taxonomy = useQuery({ queryKey: ["partner-stays", "taxonomy"], queryFn: fetchStayTaxonomy });
  const properties = useQuery({
    queryKey: ["partner-stays", "properties"],
    queryFn: fetchPartnerStayProperties,
  });

  const propertyTypes = useMemo(() => stayPropertyTypes(taxonomy.data ?? []), [taxonomy.data]);
  const variantById = useMemo(() => {
    const map = new Map<string, StayTaxonomyVariant>();
    for (const type of propertyTypes) map.set(type.variant.id, type.variant);
    return map;
  }, [propertyTypes]);

  const all = properties.data ?? [];
  const current = all.filter((property) => property.listing_status !== "ARCHIVED");
  const archived = all.filter((property) => property.listing_status === "ARCHIVED");
  // A host with nothing listed yet has only one thing to do here: list their first property.
  const firstListing = properties.isSuccess && all.length === 0;

  useEffect(() => {
    if (firstListing) router.replace("/stays/new");
  }, [firstListing, router]);

  if (firstListing) return null;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-extrabold text-navy-900">{t("stays.workspace.heading")}</h1>
        </div>
        <Link href="/stays/new" className={buttonStyles({})}>
          {t("stays.workspace.addProperty")}
        </Link>
      </div>

      {taxonomy.error ? (
        <p className="text-sm text-danger-text">{friendlyErrorMessage(taxonomy.error)}</p>
      ) : null}

      <SectionNav label={t("stays.sections.ariaLabel")} items={sections} />

      {properties.isSuccess && all.length > 0 ? (
        <div role="tablist" aria-label={t("stays.workspace.tabsLabel")} className="flex gap-1 border-b border-line">
          {TABS.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => openTab(key)}
              className={`-mb-px min-h-11 border-b-2 px-4 text-sm font-semibold ${
                tab === key
                  ? "border-action text-navy-900"
                  : "border-transparent text-text-secondary hover:text-navy-900"
              }`}
            >
              {t(TAB_LABEL[key])}
            </button>
          ))}
        </div>
      ) : null}

      {tab === "plan" && properties.isSuccess && all.length > 0 ? <PlanPanel properties={current} /> : null}
      {tab === "payments" && properties.isSuccess && all.length > 0 ? <PlanPayments /> : null}

      {tab === "properties" ? (
      <>
      {properties.isSuccess && all.length > 0 ? <StaySummaryCards /> : null}
      {properties.isSuccess && all.length > 0 ? <PlanStrip /> : null}

      {properties.isLoading ? <p className="text-sm text-text-secondary">{t("common.loading")}</p> : null}
      {properties.error ? (
        <p className="text-sm text-danger-text">{friendlyErrorMessage(properties.error)}</p>
      ) : null}

      {current.length > 0 ? (
        <ul className="flex flex-col gap-4">
          {current.map((property) => (
            <li key={property.id}>
              <PropertyCard
                property={property}
                variant={variantById.get(property.variant)}
              />
            </li>
          ))}
        </ul>
      ) : properties.isSuccess && all.length > 0 ? (
        <EmptyState
          compact
          title={t("stays.workspace.noActiveTitle")}
          description={t("stays.workspace.noActiveDescription")}
        />
      ) : null}

      {archived.length > 0 ? (
        <section className="flex flex-col gap-3">
          <button
            type="button"
            className="self-start text-sm font-semibold text-text-link"
            onClick={() => setShowArchived((open) => !open)}
            aria-expanded={showArchived}
          >
            {showArchived
              ? t("stays.workspace.hideArchived", { n: archived.length })
              : t("stays.workspace.showArchived", { n: archived.length })}
          </button>
          {showArchived ? (
            <ul className="flex flex-col gap-4">
              {archived.map((property) => (
                <li key={property.id}>
                  <PropertyCard property={property} variant={variantById.get(property.variant)} />
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      </>
      ) : null}
    </div>
  );
}
