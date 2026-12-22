import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";

export const metadata: Metadata = {
  title: "US Swine Influenza HA Tracker | Propenster Labs",
  description:
    "Interactive phylogenetic dashboard and AI surveillance assistant over U.S. Swine Influenza A (H1/H3 HA) sequences classified with octoFLU and Nextstrain Augur.",
  metadataBase: new URL("https://flu.propenster.me"),
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "https://flu.propenster.me/",
    siteName: "Propenster Labs — US Swine Influenza HA Tracker",
    title: "US Swine Influenza HA Tracker",
    description:
      "Explore U.S. Swine Influenza A HA phylogenies (octoFLU + Nextstrain Augur) with an integrated AI surveillance assistant and 95% Wilson CIs.",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <Script
          src="https://www.googletagmanager.com/gtm.js?id=GTM-PJ6TXZ9W"
          strategy="afterInteractive"
        />
        <Script id="gtm-init" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || [];
            window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());`}
        </Script>
      </head>
      <body suppressHydrationWarning className="antialiased overflow-hidden">
        {children}
      </body>
    </html>
  );
}
