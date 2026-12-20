import { ToolIcon, toolLabel, type ToolIconKey } from "../tool-icons";
import { SECTION_HEADING_CLASS } from "./policy-list";

/**
 * "The professional brings" and "Please keep ready": small icon tiles, four to a row.
 *
 * One component for both lists so they always look alike. It renders nothing for an empty list,
 * so a service whose data has no tools shows no heading and no sample tiles.
 */
export function IconTileGrid({
  title,
  items,
  headingClassName,
  className,
  fallbackIcon = "wrench",
}: {
  title: string;
  items: readonly string[];
  /** The icon for an item no keyword matches: the wrench for tools, a tick for keep-ready items. */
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
      <ul className="mt-3 grid list-none grid-cols-4 gap-2 p-0">
        {items.map((item) => (
          <li
            key={item}
            className="flex flex-col items-center gap-1.5 rounded-xl border border-line/70 bg-white px-1 py-2.5 text-center"
          >
            <ToolIcon label={item} fallback={fallbackIcon} className="size-7 shrink-0 text-navy-800" />
            <span className="line-clamp-2 text-[11px] font-semibold leading-tight text-navy-900">
              {toolLabel(item)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
