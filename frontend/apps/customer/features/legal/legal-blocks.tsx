import { LegalBlocks, splitLegalBlocks, type LegalBlockData } from "@vsolve/ui";
import type { ReactNode } from "react";

import type { LegalSection } from "./legal-document";

export { LegalSummary } from "@vsolve/ui";

/**
 * Turns a document's blocks (contract 1.139.0) into the sections `LegalDocument` lays out.
 *
 * Each level-2 heading ("12. Payments") starts a section, numbered with its own clause number so
 * "12.3" in the text sits under the badge that says 12. Anything before the first heading is the
 * document's opening and comes back separately. The block renderer itself is shared with the
 * Partner site (`@vsolve/ui`), so both publish the same text the same way.
 */
export function sectionsFromBlocks(blocks: readonly LegalBlockData[]): {
  opening: ReactNode;
  sections: LegalSection[];
} {
  const { opening, sections } = splitLegalBlocks(blocks);
  return {
    opening: opening.length ? <LegalBlocks blocks={opening} /> : null,
    sections: sections.map((section) => ({
      id: section.id,
      number: section.number,
      title: section.title,
      body: <LegalBlocks blocks={section.blocks} />,
    })),
  };
}
