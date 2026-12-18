"use client";

import { useQuery } from "@tanstack/react-query";
import { request } from "@vsolve/api-client";
import { friendlyErrorMessage } from "@vsolve/query";
import { formatDate, formatMoney } from "@vsolve/ui";
import { getApiClient } from "@/lib/api/browser";
import { PUBLIC_API_BASE_URL } from "@/lib/api/config";

export function ContactPackages({ enabled }: { enabled: boolean }) {
  const query = useQuery({
    queryKey: ["stays", "contact-packages"],
    enabled,
    queryFn: () => request(() => getApiClient().GET("/api/v1/me/stays/contact-packages")),
  });
  return (
    <section className="rounded-control border border-line p-4">
      <h2 className="font-bold">Your contact packages</h2>
      {query.isLoading ? <p>Loading packages…</p> : null}
      {query.error ? <p role="alert">{friendlyErrorMessage(query.error)}</p> : null}
      {query.isSuccess && query.data.length === 0 ? <p>No packages purchased yet.</p> : null}
      <ul className="divide-y divide-line">
        {query.data?.map((purchase) => (
          <li key={purchase.id} className="py-3">
            <p>{purchase.package} · {formatDate(purchase.paid_at)}</p>
            <p>
              {purchase.is_usable
                ? `${purchase.contacts_left} ${purchase.contacts_left === 1 ? "contact" : "contacts"} left`
                : "Expired · no contacts left to use"}
              {" · "}{formatMoney(purchase.amount_paise)}
            </p>
            {purchase.expires_at ? (
              <p className="text-xs text-text-secondary">
                {purchase.is_usable ? "Valid till" : "Ended"} {formatDate(purchase.expires_at)}
              </p>
            ) : null}
            {purchase.documents.map((document) => (
              <a key={String(document.id)} className="block underline"
                href={`${PUBLIC_API_BASE_URL}/api/v1/me/stays/documents/${String(document.id)}/pdf`}>
                {document.kind === "INVOICE" ? "Download invoice" : "Download credit note"} · {String(document.number)}
              </a>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
