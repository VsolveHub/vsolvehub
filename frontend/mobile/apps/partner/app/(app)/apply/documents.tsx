import { usePartnerApplication } from "@/features/application/queries";
import { DocumentsStep } from "@/features/application/view/documents-step";
import { OwnerDocumentsStep } from "@/features/shared-rides/papers";

export default function DocumentsPage() {
  const application = usePartnerApplication().data;
  return application?.track === "SHARED_DRIVER" ? <OwnerDocumentsStep application={application} /> : <DocumentsStep />;
}
