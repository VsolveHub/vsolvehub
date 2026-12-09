import { redirect } from "next/navigation";

/** Crew documents are no longer reviewed; an old link lands on the crew leads to approve. */
export default function CrewDocumentsPage() {
  redirect("/operations/partners?mode=crew-leads");
}
