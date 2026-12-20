import {
  KEEP_READY_ICON_FALLBACK,
  TOOL_ICON_FALLBACK,
  serviceSheetIcon,
  serviceSheetIconId,
  toolLabel,
  type ServiceSheetIconId,
} from "@vsolve/query/service-sheet-icons";

/**
 * The icon beside a tool or a "keep ready" item on a service sheet.
 *
 * Which icon a label gets, and the shapes themselves, live in `@vsolve/query/service-sheet-icons`,
 * shared with the phone app: Google Material Symbols and Phosphor icons, one picked for every label
 * in the service content, keyword rules for labels Operations type, then the caller's fallback.
 * This file only draws the chosen shape, filled with the text colour.
 */

export type ToolIconKey = ServiceSheetIconId;
export { KEEP_READY_ICON_FALLBACK, TOOL_ICON_FALLBACK, toolLabel };

/** The icon id for a label: its own icon, else the first keyword rule, else `fallback`. */
export const toolIconKey = serviceSheetIconId;

/** The icon for a label. Decorative: the label beside it is the accessible text. */
export function ToolIcon({
  label,
  className,
  fallback = TOOL_ICON_FALLBACK,
}: {
  label: string;
  className?: string;
  /** The icon when nothing matches: a toolbox for tools, a tick for keep-ready items. */
  fallback?: ToolIconKey;
}) {
  const icon = serviceSheetIcon(label, fallback);
  return (
    <svg
      viewBox={icon.viewBox}
      fill="currentColor"
      className={className}
      aria-hidden
      focusable="false"
      data-tool-icon={icon.id}
    >
      {icon.paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
