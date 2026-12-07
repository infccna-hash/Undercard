import type { MetadataRoute } from "next";

/** Lets Undercard be installed to a phone's home screen like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Undercard",
    short_name: "Undercard",
    description: "An invite-only fight club you play with friends. Turn-based, nothing hidden, the better plan wins.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    background_color: "#eef3fb",
    theme_color: "#ff3341",
    orientation: "portrait",
    categories: ["games", "social"],
    prefer_related_applications: false,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
