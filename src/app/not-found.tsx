import Link from "next/link";

export default function NotFound() {
  return (
    <div className="pt-6">
      <h1 className="display-pop text-5xl sm:text-6xl">Nobody here</h1>
      <p className="mt-4 text-lg text-muted">That fighter, fight or chapter doesn&apos;t exist.</p>
      <Link href="/dashboard" className="btn mt-6">Back to your fights</Link>
    </div>
  );
}
