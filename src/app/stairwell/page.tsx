import { redirect } from "next/navigation";

/** The Stairwell is the home page now. Old links land there. */
export default async function Stairwell({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  redirect(view === "chapter" ? "/?view=chapter" : "/");
}
