import { requireOptionalNativeModule } from "expo";
import { File } from "expo-file-system";
import { Share } from "react-native";

import { sharePdf } from "@/lib/pdf-document";
import type { QuoteCardView } from "../adapters";
import type { PriceLineView } from "./price-lines";

// These strings include free-form entries by the professional. Keep every value
// in a text node so the print WebView cannot load markup or external resources.
function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function section(heading: string, content: string) {
  return content ? `<h2>${escapeText(heading)}</h2>${content}` : "";
}

function row(title: string, amount: string, note?: string | null) {
  return `<tr><td>${escapeText(title)}${note ? `<small>${escapeText(note)}</small>` : ""}</td><td>${escapeText(amount)}</td></tr>`;
}

function table(heading: string, rows: string[]) {
  return section(heading, rows.length ? `<table>${rows.join("")}</table>` : "");
}

function paragraphs(values: readonly (string | null | undefined)[]) {
  return values.map((s) => s ? `<p>${escapeText(s)}</p>` : "").join("");
}

function estimateHtml(card: QuoteCardView, lines: readonly PriceLineView[], serviceName: string) {
  const included = card.materialFulfilmentMode === "PARTNER_TURNKEY";
  const supplies = included ? card.includedSupplyList : card.materialList;
  const costs = lines.map((line) => row(line.title, line.amountLabel, line.note));
  if (card.rateLabel) costs.push(row("Per worker per day", card.rateLabel));
  if (card.discountPaise > 0) costs.push(row("Discount", "−" + card.discountLabel));
  costs.push(row(card.taxBasis === "INCLUSIVE" ? "Tax included" : "Tax added", card.taxLabel));
  const valid = card.validUntil ? new Date(card.validUntil).toLocaleDateString("en-IN") : null;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <style>
      @page { margin: 14mm }
      body { color:#102443; font:14px/1.45 sans-serif; overflow-wrap:anywhere }
      header { border-top:4px solid #ef7400; padding-top:12px }
      h1 { font-size:24px; margin:8px 0 }
      h2 { font-size:16px; margin:20px 0 4px; break-after:avoid }
      p { margin:4px 0; white-space:pre-line }
      table { width:100%; border-collapse:collapse; table-layout:fixed }
      tr { break-inside:avoid }
      td { border-bottom:1px solid #d9dfe7; padding:7px 0; vertical-align:top }
      td:last-child { text-align:right; width:31% }
      small { display:block; font-size:12px; color:#455569 }
    </style></head><body>
    <header>Vsolve Hub · Estimate · Revision ${card.revision}
      <h1>${escapeText(serviceName)} — ${escapeText(card.payableLabel)}</h1>
      ${paragraphs([card.vendorName, card.completionDays ? `${card.completionDays} working days` : null,
        card.isExpired ? "Price expired" : valid ? `Valid until ${valid}` : null])}
    </header>
    ${table("Cost breakdown", costs)}
    ${table("Payment stages", card.stages.map((stage, i) => row(stage.title || `Stage ${i + 1}`, stage.amountLabel,
      [stage.deliverable, stage.endsOn ? `By ${stage.endsOn}` : null].filter(Boolean).join(" · "))))}
    ${section("Scope", paragraphs([card.scopeSummary, ...card.inclusions]))}
    ${section("Exclusions", paragraphs(card.exclusions))}
    ${section("Scope notes", paragraphs([card.warrantyTerms]))}
    ${table(included ? "Materials included" : "Materials you buy separately",
      supplies.map((item) => row(item.title, item.quantityLabel, [item.spec, item.note].filter(Boolean).join(" · "))))}
    ${supplies.length ? paragraphs([card.brandTierLabel]) : ""}
    </body></html>`;
}

function estimateText(card: QuoteCardView) {
  return [
    `${card.vendorName ?? "Estimate"} — ${card.payableLabel}`,
    card.scopeSummary,
    card.inclusions.length > 0 ? `Includes: ${card.inclusions.join(", ")}` : null,
    card.exclusions.length > 0 ? `Not included: ${card.exclusions.join(", ")}` : null,
    card.warrantyTerms !== null ? `Scope notes: ${card.warrantyTerms}` : null,
    "Shared from Vsolve",
  ].filter((line): line is string => line !== null).join("\n");
}

export async function shareEstimatePdf(card: QuoteCardView, lines: readonly PriceLineView[], serviceName: string) {
  // Store builds up to 1.2.0 do not contain the print module, and an over-the-air update cannot
  // add it. Those apps share the estimate as text until the next store build.
  if (requireOptionalNativeModule("ExpoPrint") === null) {
    await Share.share({ title: `${card.vendorName ?? "Estimate"} — ${card.payableLabel}`, message: estimateText(card) });
    return;
  }
  const { printToFileAsync } = await import("expo-print");
  const { uri } = await printToFileAsync({ html: estimateHtml(card, lines, serviceName) });
  const temporary = new File(uri);
  try {
    const name = `estimate-${card.proposalId.slice(0, 8)}-r${card.revision}.pdf`;
    await sharePdf(await temporary.arrayBuffer(), name, "Share estimate");
  } finally {
    if (temporary.exists) temporary.delete();
  }
}
