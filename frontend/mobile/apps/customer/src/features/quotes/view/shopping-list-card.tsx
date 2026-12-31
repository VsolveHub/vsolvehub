// Ported from frontend/apps/customer/features/quotes/view/shopping-list-card.tsx
import { request } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { Button, Disclosure, Sheet, Text, cn } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";

import { savePdf, sharePdf } from "@/lib/pdf-document";

import type { QuoteMaterialListRowView } from "../adapters";
import { MaterialListRows } from "./material-list-rows";

export function ShoppingListCard({
  requirementId,
  proposalId,
  rows,
  brandTierLabel,
  vendorName,
  serviceName,
  className,
}: {
  requirementId: string;
  proposalId: string;
  rows: readonly QuoteMaterialListRowView[];
  brandTierLabel: string | null;
  vendorName: string | null;
  serviceName: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"share" | "download" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const count = rows.length;
  if (count === 0) return null;

  const pdfName = `materials-${serviceName}-${proposalId.slice(0, 8)}.pdf`;
  async function handlePdf(action: "share" | "download") {
    if (busy) return;
    setBusy(action);
    setNotice(null);
    try {
      const bytes = await request(() =>
        getApiClient().GET("/api/v1/requirements/{requirement_id}/quotes/{proposal_id}/shopping-list/download/", {
          params: { path: { requirement_id: requirementId, proposal_id: proposalId } },
          parseAs: "arrayBuffer",
        }),
      );
      if (action === "share") {
        await sharePdf(bytes, pdfName, "Share materials list");
      } else if (await savePdf(bytes, pdfName)) {
        setNotice("PDF saved to the selected folder.");
      }
    } catch {
      setNotice(action === "share" ? "Could not share the PDF. Try again." : "Could not save the PDF. Try another folder.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Disclosure summary="Materials you buy" hint={`${count} ${count === 1 ? "item" : "items"}`}
        className={cn("rounded-card border border-line bg-surface px-4 py-1", className)}>
        <View className="gap-2 pb-3">
          {brandTierLabel ? <Text className="text-sm text-text">{brandTierLabel}</Text> : null}
          <Text className="text-sm text-text-secondary">Buy these separately. The estimate excludes their cost.</Text>
          <Button variant="outline" block onPress={() => { setNotice(null); setOpen(true); }}>View list (PDF)</Button>
        </View>
      </Disclosure>

      <Sheet
        open={open}
        onOpenChange={setOpen}
        dismissable={!busy}
        title="What you need to buy"
        description={vendorName ? `Prepared by ${vendorName}` : serviceName}
        footer={
          <View className="gap-2">
            {notice ? <Text accessibilityLiveRegion="polite" className="text-sm text-text">{notice}</Text> : null}
            <View className="flex-row flex-wrap gap-2">
              <Button
                variant="outline"
                className="grow basis-28"
                onPress={() => void handlePdf("share")}
                disabled={busy !== null}
                loading={busy === "share"}
                loadingLabel="Preparing"
              >
                Share PDF
              </Button>
              <Button
                className="grow basis-32"
                onPress={() => void handlePdf("download")}
                disabled={busy !== null}
                loading={busy === "download"}
                loadingLabel="Saving"
              >
                Download
              </Button>
            </View>
          </View>
        }
      >
        <MaterialListRows rows={rows} className="pb-2" />
      </Sheet>
    </>
  );
}
