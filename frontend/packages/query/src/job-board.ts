/**
 * The job board's rules, shared by the Customer website and the Expo app so a job reads the same
 * on both. Pure TypeScript: no React, no DOM.
 *
 * Every fact function returns `null` when the employer did not say, so no screen fills a gap with
 * a guess.
 */

export interface JobListingLike {
  title?: string;
  structured_fields?: unknown;
  salary_min_paise?: number;
  salary_max_paise?: number;
  salary_period?: string;
  salary_display?: string;
  location_text?: string;
  city?: string;
  job_category?: string;
  job_type?: string;
  experience_band?: string;
  shift?: string;
  work_mode?: string;
}

export interface JobPay {
  amount: string;
  /** From the listing's own `salary_period`; `null` when it does not state one. */
  period: "month" | "year" | "day" | "hour" | null;
}

const PAY_PERIODS: Record<string, NonNullable<JobPay["period"]>> = {
  MONTHLY: "month",
  YEARLY: "year",
  ANNUAL: "year",
  DAILY: "day",
  HOURLY: "hour",
};

const SHORT_PERIOD: Record<NonNullable<JobPay["period"]>, string> = {
  month: "/mo",
  year: "/yr",
  day: "/day",
  hour: "/hr",
};

const LABELS: Record<string, string> = {
  FRESHER: "Fresher",
  "0_1": "Less than 1 year",
  "1_3": "1 to 3 years",
  "3_5": "3 to 5 years",
  "5_PLUS": "5+ years",
  ANY: "Any experience",
  ON_SITE: "On-site",
  ONSITE: "On-site",
  HYBRID: "Hybrid",
  REMOTE: "Remote",
  WORK_FROM_HOME: "Work from home",
  FIELD: "Field work",
  FULL_TIME: "Full time",
  PART_TIME: "Part time",
  CONTRACT: "Contract",
  TEMPORARY: "Temporary",
  INTERNSHIP: "Internship",
  DAY: "Day shift",
  DAY_SHIFT: "Day shift",
  NIGHT: "Night shift",
  NIGHT_SHIFT: "Night shift",
  ROTATIONAL: "Rotational shift",
  ROTATIONAL_SHIFT: "Rotational shift",
  FLEXIBLE: "Flexible hours",
};

const text = (value: unknown) => (value == null ? "" : String(value).trim());

function fieldsOf(listing: JobListingLike): Record<string, unknown> {
  const value = listing.structured_fields;
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** A server code or free text, as words. */
function label(raw: string): string | null {
  if (!raw) return null;
  return LABELS[raw.toUpperCase().replace(/[-\s]/g, "_")] ?? raw.replace(/_/g, " ");
}

/** Puts ₹ and Indian commas on every number in a typed pay line ("25000 - 45000"). */
function formatPayText(raw: string): string {
  return raw
    .replace(/₹\s*/g, "")
    .replace(/\b\d[\d,]*(\.\d+)?/g, (match) => {
      const amount = Number.parseFloat(match.replace(/,/g, ""));
      return Number.isNaN(amount) ? match : `₹${amount.toLocaleString("en-IN")}`;
    });
}

const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

export function jobPay(listing: JobListingLike): JobPay | null {
  const fields = fieldsOf(listing);
  const written = text(fields.pay_range || fields.salary_range || fields.compensation);
  if (written) return { amount: formatPayText(written), period: null };

  const min = listing.salary_min_paise ?? 0;
  const max = listing.salary_max_paise ?? 0;
  if (min > 0) {
    return {
      amount: max > min ? `${rupees(min)} – ${rupees(max)}` : rupees(min),
      period: PAY_PERIODS[text(listing.salary_period).toUpperCase()] ?? null,
    };
  }

  const display = text(listing.salary_display);
  return display ? { amount: formatPayText(display), period: null } : null;
}

/** One line for compact places: "₹12,00,000 – ₹18,00,000/yr". */
export function jobPayLine(listing: JobListingLike): string | null {
  const pay = jobPay(listing);
  if (!pay) return null;
  return pay.period ? `${pay.amount}${SHORT_PERIOD[pay.period]}` : pay.amount;
}

export function jobLocation(listing: JobListingLike): string | null {
  const fields = fieldsOf(listing);
  return text(listing.location_text || fields.location || fields.city || listing.city) || null;
}

export function jobExperience(listing: JobListingLike): string | null {
  const fields = fieldsOf(listing);
  return label(
    text(fields.experience_years || fields.experience || fields.experience_band || listing.experience_band),
  );
}

export function jobWorkMode(listing: JobListingLike): string | null {
  return label(text(listing.work_mode || fieldsOf(listing).work_mode));
}

export function jobEmploymentType(listing: JobListingLike): string | null {
  const fields = fieldsOf(listing);
  return label(text(listing.job_type || fields.role_type || fields.employment_type || fields.job_type));
}

export function jobShift(listing: JobListingLike): string | null {
  return label(text(listing.shift || fieldsOf(listing).shift));
}

// ---------------------------------------------------------------------------
// Categories

export type JobCategoryKey = "it" | "finance" | "healthcare" | "retail" | "logistics" | "construction";

export const JOB_CATEGORIES: readonly { key: JobCategoryKey; label: string }[] = [
  { key: "it", label: "IT & Software" },
  { key: "finance", label: "Accounts & Finance" },
  { key: "healthcare", label: "Healthcare" },
  { key: "retail", label: "Retail & Shop Staff" },
  { key: "logistics", label: "Logistics" },
  { key: "construction", label: "Construction" },
];

export function jobCategoryKey(category?: string, title?: string): JobCategoryKey {
  const words = `${category || ""} ${title || ""}`.toLowerCase();
  const site = /\b(construction|site|civil|builder|mason)\b/;

  if (/\b(it|software|computer|developer|engineer|full stack|frontend|backend|react|node|qa|programmer|coder|tech)\b/.test(words)) {
    return site.test(words) ? "construction" : "it";
  }
  if (/\b(construction|site|civil|builder|mason|carpenter|painter|electrician|plumber|supervisor)\b/.test(words)) {
    return "construction";
  }
  if (/\b(health|medic|nurse|doctor|pharmacist|pharma|clinic|hospital|lab technician)\b/.test(words)) {
    return "healthcare";
  }
  if (/\b(account|finance|tally|gst|tax|bookkeep|auditor)\b/.test(words)) return "finance";
  if (/\b(logistics|warehouse|manufacturing|delivery|driver|transport|packer|helper|loader|dispatch|rider)\b/.test(words)) {
    return "logistics";
  }
  return "retail";
}

// ---------------------------------------------------------------------------
// Filters and sort

export interface JobFilters {
  /** Server codes from `GET /api/v1/jobs/options` (`work_modes`). */
  workModes: string[];
  /** Server codes from the same endpoint (`job_types`). */
  employmentTypes: string[];
  minSalary: number | undefined;
}

export const NO_JOB_FILTERS: JobFilters = { workModes: [], employmentTypes: [], minSalary: undefined };

export const JOB_SALARY_PRESETS = [
  { label: "₹20,000+", value: 2000000 },
  { label: "₹30,000+", value: 3000000 },
  { label: "₹40,000+", value: 4000000 },
  { label: "₹60,000+", value: 6000000 },
] as const;

export const JOB_SORT_OPTIONS = [
  { value: "latest", label: "Latest posted" },
  { value: "pay", label: "Pay: high to low" },
  { value: "relevant", label: "Most relevant" },
] as const;

export function toggleJobFilter(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter((row) => row !== value) : [...values, value];
}

export function activeJobFilterCount(filters: JobFilters): number {
  return (
    filters.workModes.length + filters.employmentTypes.length + (filters.minSalary === undefined ? 0 : 1)
  );
}

/** The filters as `GET /api/v1/listings` takes them: several choices are comma separated. */
export function jobFilterParams(filters: JobFilters) {
  return {
    work_mode: filters.workModes.join(","),
    employment_type: filters.employmentTypes.join(","),
    min_salary: filters.minSalary,
  };
}

/** The server knows `latest`, `salary_high` and `salary_low`; anything else is latest. */
export function jobSortParam(sort: string): string {
  return sort === "pay" ? "salary_high" : sort;
}

/** A withdrawn or expired application no longer counts: the server lets the seeker apply again. */
export function isLiveApplication(row: { status?: string | null }): boolean {
  return row.status !== "WITHDRAWN" && row.status !== "EXPIRED";
}
