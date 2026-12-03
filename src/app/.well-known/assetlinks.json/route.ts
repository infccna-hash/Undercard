/**
 * Digital Asset Links: tells Android that the Undercard app may open this
 * site full screen (a Trusted Web Activity, without a browser bar).
 * ANDROID_CERT_SHA256 is the SHA-256 fingerprint of the key that signs the app
 * (comma-separate several, e.g. your upload key and Play's signing key).
 * See docs/ANDROID.md.
 */
export const dynamic = "force-dynamic";

export function GET() {
  const fingerprints = (process.env.ANDROID_CERT_SHA256 ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  const body = fingerprints.length
    ? [
        {
          relation: ["delegate_permission/common.handle_all_urls"],
          target: { namespace: "android_app", package_name: process.env.ANDROID_PACKAGE ?? "com.undercard.app", sha256_cert_fingerprints: fingerprints },
        },
      ]
    : [];
  return Response.json(body, { headers: { "cache-control": "public, max-age=3600" } });
}
