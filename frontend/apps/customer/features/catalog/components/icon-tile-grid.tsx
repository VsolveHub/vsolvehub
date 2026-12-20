import { TOOL_ICON_FALLBACK, ToolIcon, toolLabel, type ToolIconKey } from "../tool-icons";
import { SECTION_HEADING_CLASS } from "./policy-list";

/**
 * "The professional brings" and "Please keep ready": a short checklist, each item with its icon.
 *
 * Every label shows in full, on any phone and at any text size: it sits beside its icon and wraps
 * onto a second line instead of being cut short, and a word breaks only when nothing else fits.
 * The number of columns follows the room there is rather than a fixed count: two on a phone, one
 * on a narrow screen or with large text, three in the wider panels. The minimum column width is in
 * rem, so it grows with the reader's own font size.
 *
 * One component for both lists so they always look alike. It renders nothing for an empty list,
 * so a service whose data has no tools shows no heading and no sample items.
 */
export function IconTileGrid({
  title,
  items,
  headingClassName,
  className,
  fallbackIcon = TOOL_ICON_FALLBACK,
}: {
  title: string;
  items: readonly string[];
  /** The icon for an item nothing matches: a toolbox for tools, a tick for keep-ready items. */
  fallbackIcon?: ToolIconKey;
  /** The panel uses its own heading style; the sheet and page use the policy headings. */
  headingClassName?: string;
  className?: string;
}) {
  if (items.length === 0) return null;
  const headingId = `tiles-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;

  return (
    <section aria-labelledby={headingId} className={className}>
      <h2 id={headingId} className={headingClassName ?? SECTION_HEADING_CLASS}>
        {title}
      </h2>
      <ul className="mt-3 grid list-none grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-3 gap-y-2.5 p-0">
        {items.map((item) => (
          <li key={item} className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-navy-50">
              <ToolIcon label={item} fallback={fallbackIcon} className="size-5 text-navy-800" />
            </span>
            <span className="min-w-0 break-words text-sm leading-snug text-navy-900 hyphens-auto">
              {toolLabel(item)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
