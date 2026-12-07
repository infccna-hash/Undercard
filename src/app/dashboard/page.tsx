import { redirect } from "next/navigation";

/**
 * The old dashboard was split (keep-or-cut, Dec 2026): your fights, Blitz and
 * the call-out live on the Floor; the morning report, puzzle, tonight's card,
 * your rival and your rack pieces are the Today box on the wall. Old links and
 * bookmarks land on the Floor.
 */
export default function Dashboard() {
  redirect("/floor");
}
