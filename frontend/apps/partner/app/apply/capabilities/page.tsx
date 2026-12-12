import { redirect } from "next/navigation";

/**
 * "Specialist work" is now part of "Work you do" (contract 1.138.0): team and project work is
 * picked with the application and added later from Me › My work. Old links land there.
 */
export default function ApplyCapabilitiesPage() {
  redirect("/me/work");
}
