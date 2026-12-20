import { useState } from "react";
import { Pressable, View } from "react-native";

import { useQuery } from "@tanstack/react-query";
import { describeError } from "@vsolve/query/native";
import { Text, formatMoney } from "@vsolve/mobile-ui";

import { SharingUnavailableError, sharePdf } from "@/lib/pdf-document";

import {
  CONTACT_PACKAGES_KEY,
  fetchContactPackages,
  fetchStayDocumentPdf,
  type ContactPurchase,
} from "../contact-queries";

function dateText(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** What the customer sees for one package: whether its contacts can still be used. */
export function packageStatus(purchase: Pick<ContactPurchase, "is_usable" | "contacts_left">): string {
  if (!purchase.is_usable) return "Expired · no contacts left to use";
  return `${purchase.contacts_left} ${purchase.contacts_left === 1 ? "contact" : "contacts"} left`;
}

type PdfState = "idle" | "working" | "failed" | "unavailable";

function DocumentButton({ document }: { document: ContactPurchase["documents"][number] }) {
  const [state, setState] = useState<PdfState>("idle");
  const credit = document.kind === "CREDIT_NOTE";

  async function share() {
    setState("working");
    try {
      const bytes = await fetchStayDocumentPdf(document.id);
      await sharePdf(bytes, document.number, `${credit ? "Credit note" : "Invoice"} ${document.number}`);
      setState("idle");
    } catch (error) {
      setState(error instanceof SharingUnavailableError ? "unavailable" : "failed");
    }
  }

  return (
    <View className="mt-2 items-start gap-1">
      <Pressable
        accessibilityRole="link"
        accessibilityState={{ busy: state === "working", disabled: state === "working" }}
        className="min-h-11 justify-center"
        onPress={() => void share()}
        disabled={state === "working"}
        accessibilityLabel={`${credit ? "Download credit note" : "Download invoice"} ${document.number}`}
      >
        <Text className="text-base text-text underline">
          {state === "working" ? "Preparing PDF" : `${credit ? "Download credit note" : "Download invoice"} · ${document.number}`}
        </Text>
      </Pressable>
      {state === "failed" ? (
        <Text className="text-xs text-danger-text" accessibilityRole="alert">
          The PDF could not be prepared. Try again.
        </Text>
      ) : null}
      {state === "unavailable" ? (
        <Text className="text-xs text-danger-text" accessibilityRole="alert">
          This phone cannot open or save files from this app.
        </Text>
      ) : null}
    </View>
  );
}

/** "Your contact packages": the date, the package, what is left, the amount and its invoice. */
export function ContactPackages({ enabled }: { enabled: boolean }) {
  const packages = useQuery({ queryKey: CONTACT_PACKAGES_KEY, queryFn: fetchContactPackages, enabled });
  const rows = packages.data ?? [];

  return (
    <View className="rounded-control border border-line p-4">
      <Text accessibilityRole="header" className="text-base font-bold text-text">Your contact packages</Text>
      {packages.isLoading ? <Text className="text-base">Loading packages…</Text> : null}
      {packages.error ? (
        <Text accessibilityRole="alert" className="text-base">
          {describeError(packages.error, "read").message}
        </Text>
      ) : null}
      {packages.isSuccess && rows.length === 0 ? (
        <Text className="text-base">No packages purchased yet.</Text>
      ) : null}
      {rows.map((purchase, index) => (
        <View key={purchase.id} className={index === 0 ? "py-3" : "border-t border-line py-3"}>
          <Text className="text-base">
            {purchase.package} · {dateText(purchase.paid_at)}
          </Text>
          <Text className="text-base">
            {packageStatus(purchase)} · {formatMoney(purchase.amount_paise)}
          </Text>
          {purchase.expires_at ? (
            <Text className="text-xs text-text-secondary">
              {purchase.is_usable ? "Valid till" : "Ended"} {dateText(purchase.expires_at)}
            </Text>
          ) : null}
          {purchase.documents.map((document) => (
            <DocumentButton key={document.id} document={document} />
          ))}
        </View>
      ))}
    </View>
  );
}
