export { cn } from "./cn";

// Actions
export { Button, buttonStyles } from "./button";
export type { ButtonProps } from "./button";
export { Spinner } from "./spinner";
export { LoadMore } from "./load-more";
export type { LoadMoreProps } from "./load-more";

// Form controls
export { Field, useFieldContext, controlChrome } from "./field";
export type { FieldProps } from "./field";
export { Input, Textarea } from "./input";
export type { InputProps, TextareaProps } from "./input";
// A phone number for a country whose code we already know, so Indian users never
// type `+91`. The country is a prop rather than a constant because this package
// is shared by three apps.
export { PhoneField, PHONE_COUNTRIES, toE164, toNationalDigits } from "./phone-field";
export type { PhoneCountry, PhoneFieldProps } from "./phone-field";
export { Select } from "./select";
export type { SelectProps } from "./select";
export { QuantityStepper } from "./quantity-stepper";
export type { QuantityStepperProps } from "./quantity-stepper";
// Responsive branching for the rare case CSS cannot express: two layouts that
// need different DOM. See the hook's own note before reaching for it.
export { useMediaQuery, useIsWideScreen } from "./use-media-query";
export { useHydrated } from "./use-hydrated";
export {
  usePushPermission,
  PARTNER_DISMISS_KEY,
  CUSTOMER_DISMISS_KEY,
  PARTNER_PROMPT_COUNT_KEY,
  CUSTOMER_PROMPT_COUNT_KEY,
} from "./usePushPermission";
export type {
  PushPermissionState,
  UsePushPermissionOptions,
  UsePushPermissionReturn,
} from "./usePushPermission";
export { ChoiceChips } from "./choice-chips";
export type { ChoiceChipOption, ChoiceChipsProps } from "./choice-chips";

// Containers
export { Card, StatCard } from "./card";
export type { CardProps } from "./card";
export { Dialog, Sheet } from "./dialog";
export type { SheetSide } from "./dialog";
// The two-column booking shape and the pieces that fill its rail. Used by the
// crew form, the matching screen, the confirmation, the project brief and the
// visit plan — see the component's own note on why the rail comes second.
export { RailLayout, RailHeadline, RailMoney } from "./rail-layout";
export type {
  RailLayoutProps,
  RailHeadlineProps,
  RailMoneyRow,
} from "./rail-layout";
export { ConfirmAction } from "./confirm-action";
export type { ConfirmActionProps } from "./confirm-action";

// Feedback and status
export { Badge } from "./badge";
export type { BadgeProps } from "./badge";
export { ErrorState } from "./error-state";
export type { ErrorStateProps, ErrorSeverity } from "./error-state";
export { EmptyState } from "./empty-state";
export type { EmptyStateProps } from "./empty-state";
export { Skeleton, SkeletonText, SkeletonRegion } from "./skeleton";
export type { SkeletonProps } from "./skeleton";
export { ProgressiveImage } from "./progressive-image";
export type { ProgressiveImageProps } from "./progressive-image";
export { PhotoViewer, WholePhoto, useSwipe } from "./photo-viewer";
export type { ViewerPhoto } from "./photo-viewer";
export { ToastProvider, useToast } from "./toast";
export { ServiceRatingDialog, ServiceRatingList } from "./service-rating";
export type {
  ListedServiceRating,
  ServiceRatingDialogProps,
} from "./service-rating";

// Navigation
export { Stepper } from "./stepper";
// One control standing in for what used to be three top-level nav items. The
// styles are exported beside the component because a segment that changes
// *where you are* has to be a link, and this package owns no router.
export { SegmentedTrack, SegmentCount, segmentStyles } from "./segmented";

// Record and summary primitives shared by the M2 requirement, quote, engagement
// and Operations surfaces. Each renders server-supplied, server-authorized
// values — none of them decide what a reader is allowed to see.
export { Timeline, TimelineEvent } from "./timeline";
export type { TimelineEventProps, TimelineProps, TimelineTone } from "./timeline";
export { AttachmentList } from "./attachment-list";
export type {
  Attachment,
  AttachmentKind,
  AttachmentListProps,
  AttachmentStatus,
} from "./attachment-list";
// The M2 estimate kit: the three shapes every priced screen repeats. Built once
// here so nine parallel screen builds compose the same row, band and dock rather
// than each inventing one.
export { SectionBand } from "./section-band";
export type { SectionBandProps } from "./section-band";
export { FactTile } from "./fact-tile";
export type { FactTileProps } from "./fact-tile";
export { StepDock } from "./step-dock";
export type { StepDockProps } from "./step-dock";

export { AddressSummary, ScheduleSummary, PersonCount, FactList } from "./summary";
export type {
  AddressSummaryProps,
  FactListProps,
  PersonCountProps,
  ScheduleSummaryProps,
} from "./summary";

// Authentication. Presentational only — pair with `useOtpFlow` from @vsolve/query.
export { OtpForm } from "./otp-form";
export type { OtpFormProps } from "./otp-form";
export { WhatsAppUpdatesSwitch } from "./whatsapp-updates-switch";
export type { WhatsAppUpdatesSwitchProps } from "./whatsapp-updates-switch";

// Brand
export { Logo } from "./logo";

// Localisation plumbing. English only in Milestone 1; the seam exists so Telugu
// and Hindi land as catalogue files rather than component rewrites.
export {
  I18nProvider,
  useTranslator,
  useT,
  useTOrDefault,
} from "./i18n";
// From the plain module, not the "use client" one, so server components can call it.
export { createTranslator, DEFAULT_LOCALE } from "./i18n-core";
export type { Catalog, Locale, Message, Translator } from "./i18n-core";

// The signature device: money, countdowns and OTP codes.
export {
  Readout,
  formatMoney,
  formatInrRupees,
  formatMoneyText,
  formatDate,
  parseDisplayDate,
  formatDateTime,
  formatDuration,
  describeDuration,
} from "./readout";
export type { ReadoutProps } from "./readout";
export { IsoDateField } from "./iso-date-field";
export type { IsoDateFieldProps } from "./iso-date-field";

// Explanation that is available without being in the way. Never for a decision
// or a legal disclosure — see the component's own note.
export { Disclosure } from "./disclosure";
export type { DisclosureProps } from "./disclosure";

// Operations console layout primitives
export { PageHeader } from "./page-header";
export type { PageHeaderProps } from "./page-header";
export { Toolbar } from "./toolbar";
export type { ToolbarProps, ActiveFilter } from "./toolbar";
export { SplitView } from "./split-view";
export type { SplitViewProps } from "./split-view";
export { Drawer } from "./drawer";
export type { DrawerProps } from "./drawer";
export { StatusChip } from "./status-chip";
export type { StatusChipProps, StatusCategory } from "./status-chip";
export { Tooltip } from "./tooltip";
export type { TooltipProps } from "./tooltip";
export { DataTable } from "./data-table";
export type { DataTableProps, Column } from "./data-table";
export {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./table";
export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "./command-palette";
export { KeyboardHint } from "./keyboard-hint";
export type { KeyboardHintProps } from "./keyboard-hint";
export { StayRoomCard } from "./stay-room-card";
export type { StayRoomCardChip, StayRoomCardProps } from "./stay-room-card";
export { LegalBlocks, LegalSummary, LegalText, splitLegalBlocks } from "./legal-blocks";
export type { LegalBlockData, LegalBlockSection } from "./legal-blocks";
