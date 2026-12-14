import type { ReactNode } from "react";

/**
 * One block of a published legal document (contract 1.139.0, `LegalBlock`). Typed structurally so
 * this package does not depend on the generated client.
 */
export interface LegalBlockData {
  type: "heading" | "paragraph" | "list" | "table";
  text: string;
  /** 2 for a clause heading ("12. Payments"), 3 for a sub-clause heading. */
  level: number;
  anchor: string;
  items: string[];
  rows: string[][];
}

export interface LegalBlockSection {
  /** The heading's anchor, so a clause can be linked to directly. */
  id: string;
  /** The clause number from "12. Payments", when the heading has one. */
  number?: string;
  title: string;
  blocks: LegalBlockData[];
}

/**
 * Splits a document into its numbered clauses. Each level-2 heading starts a section; anything
 * before the first one is the document's opening.
 */
export function splitLegalBlocks(blocks: readonly LegalBlockData[]): {
  opening: LegalBlockData[];
  sections: LegalBlockSection[];
} {
  const opening: LegalBlockData[] = [];
  const sections: LegalBlockSection[] = [];
  for (const block of blocks) {
    if (block.type === "heading" && block.level === 2) {
      const match = /^(\d+)\.\s+(.*)$/.exec(block.text);
      sections.push({
        id: block.anchor,
        number: match ? match[1] : undefined,
        title: match ? match[2]! : block.text,
        blocks: [],
      });
    } else if (sections.length === 0) {
      opening.push(block);
    } else {
      sections[sections.length - 1]!.blocks.push(block);
    }
  }
  return { opening, sections };
}

/** A run of blocks: sub-headings, paragraphs, lists and tables, styled by the page around them. */
export function LegalBlocks({ blocks }: { blocks: readonly LegalBlockData[] }) {
  return (
    <>
      {blocks.map((block, index) => {
        const key = `${block.type}-${index}`;
        switch (block.type) {
          case "heading":
            return (
              <h3 key={key} id={block.anchor} className="scroll-mt-24">
                {block.text}
              </h3>
            );
          case "list":
            return (
              <ul key={key}>
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    <LegalText text={item} />
                  </li>
                ))}
              </ul>
            );
          case "table":
            return <LegalTable key={key} rows={block.rows} />;
          default:
            return (
              <p key={key}>
                <LegalText text={block.text} />
              </p>
            );
        }
      })}
    </>
  );
}

function LegalTable({ rows }: { rows: readonly string[][] }) {
  const [header, ...body] = rows;
  if (!header) return null;
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[20rem] text-left text-sm">
        <thead className="bg-surface-sunken text-xs font-bold text-text">
          <tr>
            {header.map((cell, index) => (
              <th key={index} scope="col" className="px-4 py-3">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-t border-line">
              {row.map((cell, index) => (
                <td key={index} className="px-4 py-3 text-text">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const CONTACT_PATTERN = /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,})|(\+91 \d{3} \d{3} \d{4})/g;

/** Plain text with any email address and +91 phone number made tappable. */
export function LegalText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(CONTACT_PATTERN)) {
    const start = match.index ?? 0;
    if (start > last) parts.push(text.slice(last, start));
    const [value, email] = match;
    parts.push(
      <a key={start} href={email ? `mailto:${email}` : `tel:${value.replace(/\s/g, "")}`}>
        {value}
      </a>,
    );
    last = start + value.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

/** The "In short" points a document opens with. Nothing when it has none. */
export function LegalSummary({ items }: { items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h2 className="text-sm font-extrabold tracking-wide text-text uppercase">In short</h2>
      <ul className="mt-3 list-disc space-y-1.5 pl-5">
        {items.map((item, index) => (
          <li key={index}>
            <LegalText text={item} />
          </li>
        ))}
      </ul>
    </div>
  );
}
