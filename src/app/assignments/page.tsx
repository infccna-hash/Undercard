import { redirect } from "next/navigation";

/**
 * Weekly assignments are retired (keep-or-cut, Dec 2026): self-reported,
 * off the club's theme, and they moved respect. Past completions stay in the
 * database; old links land on the home page.
 */
export default function Assignments() {
  redirect("/");
}
