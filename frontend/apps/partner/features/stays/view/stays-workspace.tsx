"use client";

import { useQuery } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, EmptyState, buttonStyles, useT } from "@vsolve/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import {
  fetchPartnerStayProperties,
  fetchStayTaxonomy,
  stayPropertyTypes,
  type StayTaxonomyVariant,
} from "@/features/stays/queries";
import { useStaySections } from "@/features/stays/view/stay-sections";
import { SectionNav } from "@/features/workspace/view/section-nav";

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
export function PartnerStaysWorkspace() {
  const t = useT();
  const router = useRouter();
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
          {/* No plans are sold at launch (owner, 8 December 2026): every host is on the free plan. */}
          <Badge tone="success">{t("stays.plan.free")}</Badge>
        </div>
        <Link href="/stays/new" className={buttonStyles({})}>
          {t("stays.workspace.addProperty")}
        </Link>
      </div>

      {taxonomy.error ? (
        <p className="text-sm text-danger-text">{friendlyErrorMessage(taxonomy.error)}</p>
      ) : null}

      <SectionNav label={t("stays.sections.ariaLabel")} items={sections} />

      {properties.isSuccess && all.length > 0 ? <StaySummaryCards /> : null}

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
    </div>
  );
}
