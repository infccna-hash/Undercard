import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SetupNotice } from "@/components/setup-notice";
import { env } from "@/lib/env";
import "@fontsource/bungee/400.css";
import "@fontsource-variable/rubik/wght.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Undercard", template: "%s · Undercard" },
  description: "An invite-only fight club you play with friends. Turn-based, nothing hidden, no dice: the better plan wins.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const configured = env.isConfigured();
  return (
    <html lang="en">
      <body className="min-h-dvh">
        {configured ? <SiteHeader /> : null}
        <main className="mx-auto w-full max-w-5xl px-4 pb-24 pt-8 sm:px-6">
          {configured ? children : <SetupNotice />}
        </main>
      </body>
    </html>
  );
}
