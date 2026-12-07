import { BOOT_SCRIPT } from "@/lib/boot";
import type { Metadata, Viewport } from "next";
import { getLocale } from "@/lib/i18n/server";
import { getViewer } from "@/lib/auth";
import { I18nProvider } from "@/lib/i18n/client";
import { dirOf } from "@/lib/i18n/dict";
import { ServiceWorker } from "@/components/install-button";
import { SiteHeader } from "@/components/site-header";
import { SetupNotice } from "@/components/setup-notice";
import { PlayersPanel } from "@/components/players-panel";
import { env } from "@/lib/env";
import "@fontsource/bungee/400.css";
import "@fontsource-variable/rubik/wght.css";
import "@fontsource-variable/cairo/wght.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Undercard", template: "%s · Undercard" },
  description: "An invite-only fight club you play with friends. Turn-based, nothing hidden, no dice: the better plan wins.",
  appleWebApp: { capable: true, title: "Undercard", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#ff3341" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const configured = env.isConfigured();
  const locale = await getLocale();
  const signedIn = configured ? !!(await getViewer().catch(() => ({ profile: null }))).profile : false;
  return (
    <html lang={locale} dir={dirOf(locale)} data-motion="system" data-controller="dial" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
      </head>
      <body className="min-h-dvh">
        <I18nProvider locale={locale}>
        <ServiceWorker signedIn={signedIn} />
        {configured ? <SiteHeader /> : null}
        {configured && signedIn ? (
          // Signed in: the page, with who's in the club beside it (a column on
          // a laptop, a rail of faces on a phone). See components/players-dock.
          <div className="mx-auto flex w-full max-w-[78rem] items-start gap-6 px-4 pb-24 pt-8 sm:px-6">
            <main id="main" className="min-w-0 flex-1">{children}</main>
            <PlayersPanel />
          </div>
        ) : (
          <main id="main" className="mx-auto w-full max-w-5xl px-4 pb-24 pt-8 sm:px-6">
            {configured ? children : <SetupNotice />}
          </main>
        )}
        </I18nProvider>
      </body>
    </html>
  );
}
