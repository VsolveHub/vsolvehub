import Link from "next/link";

import { LegalHero } from "./legal-document";
import type { LegalDocumentList } from "./queries";
import { legalDocumentHref } from "./routes";

type Group = LegalDocumentList["documents"][number]["group"];

/** The order and wording of the three groups, the order the API already returns them in. */
const GROUPS: { group: Group; title: string; hint: string }[] = [
  {
    group: "platform",
    title: "Terms & Conditions",
    hint: "The agreement everyone accepts to use V Solve Hub.",
  },
  {
    group: "service",
    title: "Service terms",
    hint: "The extra terms for each kind of service. They apply on top of the Terms & Conditions when you book or offer that service.",
  },
  {
    group: "policy",
    title: "Policies",
    hint: "How we handle payments, refunds, privacy, safety, reviews and complaints.",
  },
];

/**
 * Every published legal document, grouped, with the company details the law asks a platform to
 * publish (Consumer Protection (E-Commerce) Rules, 2020: name, address, contact, Grievance Officer).
 *
 * Rendered from the API list (contract 1.139.0), so a draft or a gated document never appears.
 */
export function LegalHub({ list, effectiveFrom }: { list: LegalDocumentList; effectiveFrom: string }) {
  const { company } = list;
  return (
    <main className="min-h-screen bg-[#FAF9F7] pb-16">
      <LegalHero
        title="Legal & Policies"
        subtitle={`Every term and policy that applies when you use V Solve Hub. Effective from ${effectiveFrom}.`}
      />

      <div className="mx-auto flex max-w-[1216px] flex-col gap-10 px-4 py-12 sm:px-6 lg:flex-row lg:items-start lg:px-8">
        <aside className="flex w-full flex-col gap-4 rounded-2xl border border-[#e7e2da] bg-white p-6 text-sm font-medium text-text-secondary shadow-card lg:sticky lg:top-24 lg:w-4/12 [&_a]:font-semibold [&_a]:text-action">
          <h2 className="text-xs font-bold tracking-wider text-navy-900 uppercase">Who we are</h2>
          <dl className="flex flex-col gap-3">
            <div>
              <dt className="text-[11px] font-bold tracking-wide text-text-secondary/70 uppercase">Company</dt>
              <dd className="mt-0.5 font-bold text-navy-900">{company.company_name}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold tracking-wide text-text-secondary/70 uppercase">Registered office</dt>
              <dd className="mt-0.5">{company.registered_office}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold tracking-wide text-text-secondary/70 uppercase">Email</dt>
              <dd className="mt-0.5">
                <a href={`mailto:${company.support_email}`}>{company.support_email}</a>
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold tracking-wide text-text-secondary/70 uppercase">Phone and WhatsApp</dt>
              <dd className="mt-0.5">
                <a href={`tel:${company.support_phone_e164}`}>{company.support_phone}</a> ({company.support_hours})
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold tracking-wide text-text-secondary/70 uppercase">Grievance Officer</dt>
              <dd className="mt-0.5">
                <span className="font-bold text-navy-900">{company.grievance_officer}</span>. Write to{" "}
                <a href={`mailto:${company.support_email}?subject=Grievance`}>{company.support_email}</a>{" "}
                with &ldquo;Grievance&rdquo; in the subject. We acknowledge every complaint within 48 hours
                and resolve it within one month.
              </dd>
            </div>
          </dl>
        </aside>

        <div className="flex w-full flex-col gap-8 lg:w-8/12">
          {GROUPS.map(({ group, title, hint }) => {
            const documents = list.documents.filter((document) => document.group === group);
            if (documents.length === 0) return null;
            return (
              <section key={group} aria-labelledby={`legal-${group}`} className="flex flex-col gap-3">
                <div>
                  <h2 id={`legal-${group}`} className="text-lg font-extrabold text-[#00112e]">
                    {title}
                  </h2>
                  <p className="mt-1 text-sm font-medium text-text-secondary">{hint}</p>
                </div>
                <ul className="grid gap-3 sm:grid-cols-2">
                  {documents.map((document) => (
                    <li key={document.slug}>
                      <Link
                        href={legalDocumentHref(document.slug)}
                        className="flex h-full items-center justify-between gap-3 rounded-2xl border border-[#e7e2da] bg-white px-5 py-4 text-sm font-bold text-navy-900 shadow-2xs transition-colors hover:border-[#EA580C]/40 hover:text-[#EA580C]"
                      >
                        <span>{document.title}</span>
                        {document.audience === "partner" ? (
                          <span className="shrink-0 rounded-full bg-[#EBF0FE] px-2 py-0.5 text-[10px] font-bold tracking-wide text-[#2563EB] uppercase">
                            Partners
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </main>
  );
}
