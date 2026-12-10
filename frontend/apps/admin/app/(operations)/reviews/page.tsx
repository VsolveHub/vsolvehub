import { redirect } from "next/navigation";

/** Applications and All partners are unified under `/operations/partners`. */
export default async function ReviewsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const tab = Array.isArray(query.tab) ? query.tab[0] : query.tab;
  const applicant = Array.isArray(query.applicant) ? query.applicant[0] : query.applicant;

  // Crew documents are no longer reviewed. A bookmark to that tab lands on the crew leads instead.
  if (tab === "crew-documents") {
    redirect("/operations/partners?mode=crew-leads");
  }

  if (applicant && applicant.trim()) {
    redirect(`/operations/partners?mode=review&q=${encodeURIComponent(applicant.trim())}`);
  }

  redirect("/operations/partners?mode=review");
}
