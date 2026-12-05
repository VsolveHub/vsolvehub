// Outstation trips (Taxi brief §5.5, D12-D14). The km and days are the server's.

interface OutstationQuote {
  billed_km?: number | null;
  days?: number | null;
  round_trip?: boolean;
}

/** "145 km" one way, "500 km · 2 days" for a round trip; null for any other quote. */
export function outstationRowText(quote: OutstationQuote): string | null {
  if (quote.billed_km == null) return null;
  if (!quote.round_trip || !quote.days) return `${quote.billed_km} km`;
  return `${quote.billed_km} km · ${quote.days} ${quote.days === 1 ? "day" : "days"}`;
}
