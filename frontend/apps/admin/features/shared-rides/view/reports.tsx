"use client";

import { usePagedList } from "@vsolve/query";
import { Badge, Button, EmptyState, LoadMore, Spinner, formatMoney, useToast } from "@vsolve/ui";
import Link from "next/link";
import { useState } from "react";

import { FilterGroup, Stacked, Table, Td, Th, Toolbar } from "@/features/rides/view/layout";

import { PROBLEM, REPORT_STATUS, sideLabel, whenText } from "../ops-model";
import {
  fetchBlocked,
  fetchReports,
  sharedKeys,
  useBlockPerson,
  useDecideReport,
  useSharedReport,
  useUnblock,
  type SharedBlocked,
  type SharedReport,
} from "../ops-queries";
import { CallButton, DecisionDialog, DetailHead, Line, LoadProblem, Section, StatusBadge } from "./parts";

const VIEWS = [
  { key: "OPEN", label: "Open" },
  { key: "CLOSED,WARNED,BLOCKED", label: "Closed" },
  { key: "people", label: "Blocked people" },
] as const;
type ViewKey = (typeof VIEWS)[number]["key"];

function ReportList({ status }: { status: string }) {
  const list = usePagedList([...sharedKeys.reports, status], (cursor) => fetchReports(status, cursor));
  if (list.isLoading) return <Spinner />;
  if (list.error) return <LoadProblem what="reports" error={list.error} onRetry={list.refetch} />;
  if (list.items.length === 0) {
    return <EmptyState title={status === "OPEN" ? "No open reports" : "No closed reports"} />;
  }
  return (
    <>
      <Table
        head={
          <>
            <Th>Report</Th>
            <Th>About</Th>
            <Th>Reported by</Th>
            <Th>Sent</Th>
            <Th numeric>Earlier reports</Th>
            <Th>Status</Th>
          </>
        }
      >
        {list.items.map((report) => (
          <tr key={report.id} className="relative hover:bg-surface-sunken">
            <Td>
              <Stacked
                main={
                  <Link
                    href={`/operations/rides/reports/${report.id}`}
                    className="font-semibold text-text-link after:absolute after:inset-0 hover:underline"
                  >
                    {PROBLEM[report.kind]}
                  </Link>
                }
                sub={report.code}
              />
            </Td>
            <Td>
              <Stacked main={report.about_name} sub={sideLabel(report.about_side)} />
            </Td>
            <Td>
              <Stacked main={report.reported_by_name} sub={sideLabel(report.by_side)} />
            </Td>
            <Td className="whitespace-nowrap">{whenText(report.created_at)}</Td>
            <Td numeric>{report.earlier_reports}</Td>
            <Td>
              <StatusBadge shown={REPORT_STATUS[report.status]} />
            </Td>
          </tr>
        ))}
      </Table>
      <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} label="Load more reports" />
    </>
  );
}

function Unblock({ row, onClose }: { row: SharedBlocked; onClose: () => void }) {
  const unblock = useUnblock(row.id);
  const { notify } = useToast();
  return (
    <DecisionDialog
      title={`Unblock ${row.person.name}?`}
      description="They can post and book shared trips again."
      noteMax={240}
      confirmLabel="Unblock"
      command={unblock}
      onClose={onClose}
      onConfirm={(reason) =>
        unblock.mutate(reason, {
          onSuccess: () => {
            notify(`${row.person.name} is unblocked.`);
            onClose();
          },
        })
      }
    />
  );
}

function BlockedList() {
  const list = usePagedList(sharedKeys.blocked, fetchBlocked);
  const [unblocking, setUnblocking] = useState<SharedBlocked | null>(null);
  if (list.isLoading) return <Spinner />;
  if (list.error) return <LoadProblem what="blocked people" error={list.error} onRetry={list.refetch} />;
  if (list.items.length === 0) {
    return <EmptyState title="Nobody is blocked" description="People you block from a report show up here." />;
  }
  return (
    <>
      <Table
        head={
          <>
            <Th>Person</Th>
            <Th>Reason</Th>
            <Th>Blocked</Th>
            <Th>By</Th>
            <Th>
              <span className="sr-only">Actions</span>
            </Th>
          </>
        }
      >
        {list.items.map((row) => (
          <tr key={row.id}>
            <Td>
              <Stacked main={row.person.name} sub={row.is_driver ? "Driver" : "Passenger"} />
            </Td>
            <Td>{row.reason}</Td>
            <Td className="whitespace-nowrap">{whenText(row.created_at)}</Td>
            <Td>{row.created_by_name}</Td>
            <Td>
              <Button size="sm" variant="outline" onClick={() => setUnblocking(row)}>
                Unblock
              </Button>
            </Td>
          </tr>
        ))}
      </Table>
      <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} label="Load more people" />
      {unblocking ? <Unblock row={unblocking} onClose={() => setUnblocking(null)} /> : null}
    </>
  );
}

/** Operations › Rides › Reports: what people say about each other, and who is blocked. */
export function ReportsTab() {
  const [view, setView] = useState<ViewKey>("OPEN");
  return (
    <div className="flex flex-col gap-4">
      <Toolbar>
        <FilterGroup label="Show" options={VIEWS} value={view} onChange={setView} />
      </Toolbar>
      {view === "people" ? <BlockedList /> : <ReportList status={view} />}
    </div>
  );
}

// One report ------------------------------------------------------------------------------------

function CloseReport({
  report,
  outcome,
  onClose,
}: {
  report: SharedReport;
  outcome: "CLOSED" | "WARNED";
  onClose: () => void;
}) {
  const decide = useDecideReport(report.id);
  const { notify } = useToast();
  const warn = outcome === "WARNED";
  return (
    <DecisionDialog
      title={warn ? `Warn ${report.about.name}?` : "Close without action?"}
      description={
        warn ? "They get a message in the app. It counts on their record." : "The report stays on their record."
      }
      noteMax={500}
      confirmLabel={warn ? "Send warning" : "Close report"}
      command={decide}
      onClose={onClose}
      onConfirm={(note) =>
        decide.mutate(
          { outcome, note },
          {
            onSuccess: () => {
              notify(warn ? "Warning sent." : "Report closed.");
              onClose();
            },
          },
        )
      }
    />
  );
}

function BlockPerson({ report, onClose }: { report: SharedReport; onClose: () => void }) {
  const block = useBlockPerson(report.id);
  const { notify } = useToast();
  const effect = report.block_effect;
  return (
    <DecisionDialog
      title={`Block ${report.about.name}?`}
      description="They can't post or book shared trips until someone unblocks them."
      noteMax={240}
      confirmLabel="Block"
      danger
      command={block}
      onClose={onClose}
      onConfirm={(note) =>
        block.mutate(note, {
          onSuccess: () => {
            notify(`${report.about.name} is blocked.`);
            onClose();
          },
        })
      }
    >
      <dl>
        <Line label="Upcoming rides to cancel">{effect.rides || "None"}</Line>
        <Line label="Upcoming bookings to cancel">{effect.bookings || "None"}</Line>
        <Line label="Refunds">{formatMoney(effect.refund_paise)}</Line>
      </dl>
      {effect.driving_now ? (
        <p className="rounded-lg bg-warning-surface px-3 py-2 text-sm text-warning-text">
          They are driving a trip now. It carries on unless you cancel it from the trip page.
        </p>
      ) : null}
    </DecisionDialog>
  );
}

export function ReportDetail({ reportId }: { reportId: string }) {
  const query = useSharedReport(reportId);
  const [deciding, setDeciding] = useState<"CLOSED" | "WARNED" | "BLOCKED" | null>(null);
  if (query.isPending) return <Spinner />;
  if (!query.data) return <LoadProblem what="this report" error={query.error} onRetry={query.refetch} />;
  const report = query.data;
  const open = report.status === "OPEN";
  const close = () => setDeciding(null);
  return (
    <div className="flex flex-col gap-4">
      <DetailHead
        title={PROBLEM[report.kind]}
        badges={<StatusBadge shown={REPORT_STATUS[report.status]} />}
        sub={`${report.code} · Sent ${whenText(report.created_at)}`}
        actions={
          open ? (
            <>
              <Button variant="outline" onClick={() => setDeciding("CLOSED")}>
                No action
              </Button>
              <Button variant="outline" onClick={() => setDeciding("WARNED")}>
                Send a warning
              </Button>
              {report.is_blocked ? null : (
                <Button variant="danger" onClick={() => setDeciding("BLOCKED")}>
                  Block {report.about.name.split(" ")[0]}
                </Button>
              )}
            </>
          ) : null
        }
      />
      <div className="grid gap-4 md:grid-cols-2">
        <Section title="What happened">
          <blockquote className="whitespace-pre-wrap break-words rounded-lg bg-surface-sunken p-3 text-sm text-text">
            {report.details}
          </blockquote>
          <dl>
            <Line label="Reported by">
              {report.reported_by.name} · {sideLabel(report.by_side)}
            </Line>
            <Line label="Trip">
              <Link href={`/operations/rides/shared/${report.ride_id}`} className="text-text-link hover:underline">
                {report.ride_code}
              </Link>
            </Line>
          </dl>
          <div>
            <CallButton name={report.reported_by.name} phone={report.reported_by.phone_number} />
          </div>
        </Section>
        <Section title="Reported person">
          <Stacked main={report.about.name} sub={sideLabel(report.about_side)} />
          <dl>
            <Line label="Earlier reports">{report.earlier_reports || "None"}</Line>
            <Line label="Account">
              <Badge tone={report.is_blocked ? "danger" : "success"}>{report.is_blocked ? "Blocked" : "Active"}</Badge>
            </Line>
          </dl>
          <div>
            <CallButton name={report.about.name} phone={report.about.phone_number} />
          </div>
        </Section>
      </div>
      {open ? null : (
        <Section title="Decision">
          <dl>
            <Line label="Result">{REPORT_STATUS[report.status].label}</Line>
            <Line label="Reason">{report.decision_note}</Line>
            {report.decided_at ? (
              <Line label="Decided">
                {whenText(report.decided_at)}
                {report.decided_by_name ? ` · ${report.decided_by_name}` : ""}
              </Line>
            ) : null}
          </dl>
        </Section>
      )}
      {deciding === "BLOCKED" ? <BlockPerson report={report} onClose={close} /> : null}
      {deciding === "CLOSED" || deciding === "WARNED" ? (
        <CloseReport report={report} outcome={deciding} onClose={close} />
      ) : null}
    </div>
  );
}
