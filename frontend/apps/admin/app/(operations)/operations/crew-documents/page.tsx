import { redirect } from "next/navigation";

/** Crew documents are a mode inside the unified Partners workspace. */
export default function CrewDocumentsPage() {
  redirect("/operations/partners?mode=crew-documents");
}
