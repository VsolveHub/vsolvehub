import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { IntentLink } from "@/components/intent-link";
import { connection } from "next/server";
import { Suspense } from "react";
import { EmptyState } from "@vsolve/ui";

import { RemoteImage } from "@/components/remote-image";

import {
} from "@/features/catalog/components/category-card";
import { getCategories } from "@/features/catalog/queries";
import { HomepageClientSections } from "@/features/catalog/components/homepage-client-sections";
import { JsonLd, organizationJsonLd, websiteJsonLd } from "@/features/seo/json-ld";
import { getActiveSafetyStories } from "@/features/stories/queries";
import { SafetyStoriesTray } from "@/features/stories/view/safety-stories-tray";
import { getActiveHeroSlides } from "@/features/home/hero-slides";
import { HeroCarousel } from "@/features/home/hero-carousel";
import { MobileAppSection } from "@/features/home/mobile-app-section";
import { catalogCategoryHref } from "@/lib/routes";
import { GroupedCategoryTile } from "@/features/catalog/components/grouped-category-tile";
import { HomeSearchField } from "@/features/catalog/components/home-search-field";
import { groupHomeRepairs } from "@/features/catalog/home-category-groups";
import { DEFAULT_DESCRIPTION, HOME_TITLE } from "@/lib/site";

export const metadata: Metadata = {
  // The one page that names the brand itself, so the template must not add it again.
  title: { absolute: HOME_TITLE },
  description: DEFAULT_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: HOME_TITLE, description: DEFAULT_DESCRIPTION, url: "/" },
};

export const revalidate = 300;

const APPROACH_ICON_PROPS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const APPROACH = [
  {
    title: "1. Request",
    body: "Detail your needs through our intuitive platform. We analyze the scope instantly.",
    icon: (
      <svg {...APPROACH_ICON_PROPS}>
        <path d="M12 3v3m7 1-2 2M5 7l2 2m-4 4h3m11 0h3M8.5 15.5l-1 5 4.5-3 4.5 3-1-5" />
        <circle cx="12" cy="12" r="3.5" />
      </svg>
    ),
  },
  {
    title: "2. Match",
    body: "We pair you with a top-tier, rigorously vetted professional suited for your specific task.",
    icon: (
      <svg {...APPROACH_ICON_PROPS}>
        <path d="m12 3 2.3 1.4 2.7.2 1.1 2.4 2 1.8-.6 2.7.6 2.7-2 1.8-1.1 2.4-2.7.2L12 20l-2.3-1.4-2.7-.2-1.1-2.4-2-1.8.6-2.7-.6-2.7 2-1.8L7 4.6l2.7-.2L12 3Z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    ),
  },
  {
    title: "3. Resolve",
    body: "The job is completed to our exacting standards, with seamless cashless payment.",
    icon: (
      <svg {...APPROACH_ICON_PROPS}>
        <path d="m5 12 4.5 4.5L19 7" />
      </svg>
    ),
  },
] as const;

function CategoryGridSkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
      {Array.from({ length: 4 }, (_, index) => {
        const spanClasses =
          index === 0
            ? "md:col-span-2 md:row-span-2 min-h-[24rem]"
            : index === 3
              ? "md:col-span-3 min-h-[10rem]"
              : "md:col-span-1 min-h-[10rem]";
        return (
          <div
            key={index}
            className={`rounded-card bg-surface-sunken animate-pulse ${spanClasses}`}
          />
        );
      })}
    </div>
  );
}

/**
 * Every published category, from the API (2026-08-26). The previous grid
 * hardcoded three trades — names, Unsplash URLs and copy inline — so nothing
 * new could ever surface on home without a code change. Now the first category
 * is the featured photo card and the rest follow, each on its own published
 * `image_url` with the bordered card as the fallback for a category without a
 * photo yet.
 */
async function CategoryGrid() {
  const categories = await getCategories();

  if (categories.length === 0) {
    return (
      <EmptyState
        title="No services are published yet"
        description="Our catalogue is being set up. Please check back shortly."
      />
    );
  }

  const homeItems = groupHomeRepairs(categories);
  const desktopColumnsClass =
    homeItems.length % 5 === 0 && homeItems.length % 6 !== 0
      ? "lg:grid-cols-5"
      : "lg:grid-cols-6";

  return (
    <>
      {/* Desktop: clean responsive grid showing all published categories (5 columns when 10 items, 6 otherwise) */}
      <div className={`hidden lg:grid grid-cols-4 ${desktopColumnsClass} gap-5 lg:gap-7`}>
        {homeItems.map((item) => item.kind === "group" ? (
          <GroupedCategoryTile key="repairs-maintenance" members={item.members} variant="desktop" />
        ) : (() => { const category = item.category; return (
          <IntentLink
            key={category.id}
            href={catalogCategoryHref(category.slug)}
            className="group flex flex-col items-center gap-2.5 text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <div
              className={`relative aspect-square w-full rounded-2xl bg-[#F8F9FA] border border-line/80 overflow-hidden flex items-center justify-center shadow-xs transition-all duration-200 group-hover:scale-105 group-hover:shadow-md group-hover:border-line-strong group-hover:bg-[#FFF8F3] ${
                category.image_url !== "" ? "" : "p-3.5 lg:p-4"
              }`}
            >
              {category.image_url !== "" ? (
                <span className="relative size-full">
                  <RemoteImage
                    src={category.image_url}
                    alt=""
                    fill
                    sizes="(min-width: 1280px) 200px, 16vw"
                    className="object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                </span>
              ) : (
                <span
                  aria-hidden
                  className="grid size-12 place-items-center rounded-xl bg-navy-50 text-navy-700 shadow-xs"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-6"
                  >
                    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                  </svg>
                </span>
              )}
            </div>
            <div className="w-full px-1">
              <h3 className="text-navy-900 font-bold text-sm lg:text-[15px] leading-tight group-hover:text-signal-700 transition-colors">
                {category.name}
              </h3>
            </div>
          </IntentLink>
        ); })())}
      </div>

      {/* Mobile: the whole catalogue as photo tiles, three across. */}
      <ul className="grid lg:hidden list-none grid-cols-3 gap-3 p-0">
        {homeItems.map((item) => item.kind === "group" ? (
          <li key="repairs-maintenance" className="min-w-0">
            <GroupedCategoryTile members={item.members} variant="mobile" />
          </li>
        ) : (() => { const category = item.category; return (
          <li key={category.id} className="min-w-0">
            <IntentLink
              href={catalogCategoryHref(category.slug)}
              className="flex flex-col items-center gap-2 rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              {category.image_url !== "" ? (
                <RemoteImage
                  src={category.image_url}
                  alt=""
                  width={128}
                  height={128}
                  className="aspect-square w-full rounded-[1.25rem] bg-surface-sunken object-cover shadow-xs"
                />
              ) : (
                <span
                  aria-hidden
                  className="grid aspect-square w-full place-items-center rounded-[1.25rem] bg-navy-50 text-navy-700 shadow-xs"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-6"
                  >
                    <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                  </svg>
                </span>
              )}
              <span className="line-clamp-2 w-full text-center text-[11px] font-bold leading-tight text-[#00112e]">
                {category.name}
              </span>
            </IntentLink>
          </li>
        ); })())}
      </ul>
    </>
  );
}

export default async function HomePage() {
  await connection();
  // The whole published catalogue, unfiltered (2026-08-26): the old page kept a
  // three-slug allowlist here, so no new category could ever reach the home
  // screen without a code change.
  const [categories, safetyStories] = await Promise.all([
    getCategories(),
    getActiveSafetyStories(),
  ]);
  const homeItems = groupHomeRepairs(categories);
  const heroSlides = getActiveHeroSlides();

  return (
    <main className="bg-[#FAF9F7] lg:bg-transparent min-h-screen pb-20 lg:pb-0 overflow-x-hidden">
      <JsonLd data={[organizationJsonLd(), websiteJsonLd()]} />
      <div className="mx-auto max-w-[1216px] lg:pt-8 px-4 sm:px-6 lg:px-0">
        
        {/* ---------------------------------------------------- */}
        {/* DESKTOP LAYOUT (100% UNTOUCHED & PRESERVED)          */}
        {/* ---------------------------------------------------- */}
        <div className="hidden lg:block">
          {/* Hero Section */}
          <HeroCarousel slides={heroSlides} variant="desktop" />

          {/* Safety Stories Section (Instagram-style 24h updates) */}
          <div className="mt-12 mb-2">
            <SafetyStoriesTray initialStories={safetyStories} />
          </div>

          {/* Curated Services Section */}
          <section aria-labelledby="categories-heading" className="mt-20 pb-12 bg-transparent rounded-none px-0">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between sm:gap-6 mb-8 md:mb-8">
              <div>
                <h2 id="categories-heading" className="text-[2.25rem] md:text-[2.75rem] font-extrabold tracking-tight text-navy-900">
                  Curated Services
                </h2>
                <p className="mt-2 text-[1.05rem] text-text-secondary font-normal">
                  Expertise across every domain of your property.
                </p>
              </div>
              <Link
                href="/catalog"
                className="hidden sm:inline-flex min-h-11 shrink-0 items-center self-start text-sm font-bold text-[#b46535] hover:text-action transition-colors"
              >
                View All Categories
                <svg viewBox="0 0 20 20" fill="none" className="size-4 ml-1" aria-hidden="true">
                  <path d="M4 10h11m-4-4 4 4-4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
            </div>
            <Suspense fallback={<CategoryGridSkeleton />}>
              <CategoryGrid />
            </Suspense>
          </section>

          {/* Additional Rich Sections (Best Sellers, Wellness Sliders, Promo Banners, Booking Guides) */}
          <div className="mt-20">
            <HomepageClientSections />
          </div>

          {/* The V Solve Approach Section (design: scratch/mobile-app-section-preview.html) */}
          <section aria-labelledby="approach-heading" className="vsh-approach">
            <p className="vsh-eyebrow">How it works</p>
            <h2 id="approach-heading" className="vsh-title">The V Solve Approach</h2>
            <p className="vsh-approach-intro">
              A seamless, curated process designed to deliver excellence without friction.
            </p>
            <ol className="vsh-steps">
              {APPROACH.map((step) => (
                <li key={step.title} className="vsh-step">
                  <div className="vsh-step-icon" aria-hidden="true">{step.icon}</div>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>

        {/* ---------------------------------------------------- */}
        {/* MOBILE LAYOUT (NEW PREMIUM REDESIGN MATCHING MOCKUP) */}
        {/* ---------------------------------------------------- */}
        <div className="block lg:hidden flex flex-col gap-8 pt-2">
          {/* Search Input — submits to the catalogue's `?q=` search, which works before
              hydration too, so a slow connection still gets results. */}
          <Form action="/catalog" role="search" className="relative w-full">
            <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none text-text-secondary">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="size-4 opacity-60">
                <circle cx="9" cy="9" r="6" />
                <path d="m20 20-4.5-4.5" />
              </svg>
            </div>
            {/* The input, plus a microphone where the browser can listen (same as the phone app). */}
            <HomeSearchField />
          </Form>

          {/* Hero Banner Carousel */}
          <HeroCarousel slides={heroSlides} variant="mobile" />

          {/* Safety Stories Tray */}
          <SafetyStoriesTray initialStories={safetyStories} />

          {/* Our Services Section */}
          <div className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-extrabold text-[#00112e]">Our Services</h2>
              <Link href="/catalog" className="-my-3 py-3 text-sm font-bold text-[#f87000] hover:text-[#fb8130] transition-colors">
                See All
              </Link>
            </div>
            <ul className="grid list-none grid-cols-3 gap-3 sm:gap-4 p-0">
              {homeItems.map((item, index) => item.kind === "group" ? (
                <li key="repairs-maintenance" className="min-w-0">
                  <GroupedCategoryTile members={item.members} variant="mobile" />
                </li>
              ) : (() => { const category = item.category; return (
                <li key={category.id} className="min-w-0">
                  <IntentLink
                    href={catalogCategoryHref(category.slug)}
                    className="group flex flex-col items-center gap-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                  >
                    <div className="relative aspect-square w-full rounded-2xl bg-[#F8F9FA] border border-line/80 overflow-hidden flex items-center justify-center p-2.5 shadow-xs transition-all duration-200 group-hover:scale-105 group-hover:shadow-md group-hover:border-line-strong group-hover:bg-[#FFF8F3]">
                      {category.image_url !== "" ? (
                        <span className="relative size-full">
                          <RemoteImage
                            src={category.image_url}
                            alt=""
                            fill
                            sizes="33vw"
                            // The first row is on the first screen; the rest wait for scroll.
                            loading={index < 3 ? "eager" : "lazy"}
                            className="object-contain"
                          />
                        </span>
                      ) : (
                        <span
                          aria-hidden
                          className="grid aspect-square w-full place-items-center rounded-[1.25rem] bg-navy-50 text-navy-700 shadow-xs"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="size-6"
                          >
                            <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                          </svg>
                        </span>
                      )}
                    </div>
                    <span className="line-clamp-2 w-full text-center text-[11px] sm:text-xs font-bold leading-tight text-[#00112e] group-hover:text-[#f87000] transition-colors px-0.5">
                      {category.name}
                    </span>
                  </IntentLink>
                </li>
              ); })())}
            </ul>
          </div>

          {/* Interactive sliders, guides, and diagnostic grids */}
          <HomepageClientSections />

          {/* The V Solve Way */}
          <div className="bg-[#f4f1ec] rounded-[1.5rem] p-6 shadow-2xs border border-[#e7e2da]/30">
            <h2 className="text-center text-xl font-extrabold text-[#00112e] mb-6">
              The V Solve Way
            </h2>
            <div className="relative flex flex-col gap-6 pl-2">
              {/* Vertical Connecting Line */}
              <div className="absolute left-[30px] top-6 bottom-6 w-[2px] bg-navy-900/10" />
              
              {/* Step 1 */}
              <div className="flex gap-4 items-start relative z-10">
                <div className="flex size-11 items-center justify-center rounded-full bg-[#00112e] text-white shadow-xs shrink-0">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-5">
                    <rect x="5" y="2" width="14" height="20" rx="2" ry="2" />
                    <line x1="12" y1="18" x2="12" y2="18.01" />
                  </svg>
                </div>
                <div className="flex-1 pt-1">
                  <h3 className="font-extrabold text-[#00112e] text-sm">1. Book a Service</h3>
                  <p className="text-[11px] text-text-secondary mt-0.5 font-semibold leading-relaxed">
                    Select your required service and preferred time slot easily.
                  </p>
                </div>
              </div>

              {/* Step 2 */}
              <div className="flex gap-4 items-start relative z-10">
                <div className="flex size-11 items-center justify-center rounded-full bg-[#00112e] text-white shadow-xs shrink-0">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-5">
                    <rect x="3" y="4" width="18" height="16" rx="2" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                </div>
                <div className="flex-1 pt-1">
                  <h3 className="font-extrabold text-[#00112e] text-sm">2. Get Matched</h3>
                  <p className="text-[11px] text-text-secondary mt-0.5 font-semibold leading-relaxed">
                    We assign a highly trained, background-checked professional.
                  </p>
                </div>
              </div>

              {/* Step 3 */}
              <div className="flex gap-4 items-start relative z-10">
                <div className="flex size-11 items-center justify-center rounded-full bg-[#f87000] text-white shadow-xs shrink-0">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-5">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                </div>
                <div className="flex-1 pt-1">
                  <h3 className="font-extrabold text-[#00112e] text-sm">3. Service at Home</h3>
                  <p className="text-[11px] text-text-secondary mt-0.5 font-semibold leading-relaxed">
                    Sit back and relax while our expert completes the job.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Why V Solve Hub? */}
          <div className="flex flex-col gap-4">
            <h2 className="text-xl font-extrabold text-[#00112e]">
              Why V Solve Hub?
            </h2>
            
            {/* Upfront Price Card */}
            <div className="bg-white border border-[#e7e2da]/40 rounded-[1.25rem] p-4 flex items-center gap-4 shadow-card hover:shadow-md transition-shadow">
              <div className="flex size-12 items-center justify-center rounded-full bg-[#00112e] text-white shrink-0 shadow-xs">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-5">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="m9 11 2 2 4-4" />
                </svg>
              </div>
              <div>
                <h3 className="font-extrabold text-[#00112e] text-sm">Price before you pay</h3>
                <p className="text-xs text-text-secondary mt-0.5 font-semibold">
                  See the amount for your job before payment; extras only with your approval.
                </p>
              </div>
            </div>

            {/* Skill Approval Card */}
            <div className="bg-white border border-[#e7e2da]/40 rounded-[1.25rem] p-4 flex items-center gap-4 shadow-card hover:shadow-md transition-shadow">
              <div className="flex size-12 items-center justify-center rounded-full bg-[#00112e] text-white shrink-0 shadow-xs">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-5">
                  <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                  <path d="M6 12v5c0 2 2 3 6 3s6-1 6-3v-5" />
                </svg>
              </div>
              <div>
                <h3 className="font-extrabold text-[#00112e] text-sm">Approved for each skill</h3>
                <p className="text-xs text-text-secondary mt-0.5 font-semibold">
                  Professionals are ID-verified and approved for each kind of work they take.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Full-bleed download band, outside the width-constrained container. */}
      <MobileAppSection />
    </main>
  );
}
