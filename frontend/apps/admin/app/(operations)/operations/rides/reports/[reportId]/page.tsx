import { DetailPage } from "@/features/shared-rides/view/parts";
import { ReportDetail } from "@/features/shared-rides/view/reports";

export default async function OpsReportPage({ params }: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await params;
  return (
    <DetailPage tab="reports" back="Reports">
      <ReportDetail reportId={reportId} />
    </DetailPage>
  );
}
