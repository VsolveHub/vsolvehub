import { Redirect } from "expo-router";

/**
 * "Specialist work" is now part of "Work you do" (contract 1.138.0): team and project work is
 * picked with the application and added later from Me › My work. Old links land there.
 */
export default function CapabilitiesPage() {
  return <Redirect href={"/me/work" as never} />;
}
