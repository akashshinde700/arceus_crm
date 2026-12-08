import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

// Self-hosted variable fonts (they used to load from Google Fonts at build
// time, which broke every build without live internet access - e.g. the
// self-hosted server this CRM is deployed on). OFL license: ./fonts/GEIST-LICENSE.txt
const geistSans = localFont({
  src: "./fonts/geist-var.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
});

const geistMono = localFont({
  src: "./fonts/geist-mono-var.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "Arceus CRM - Sales & Enquiry Management",
  description:
    "CRM for Arceus India - packaging machine enquiries, quotations, manufacturing pipeline, follow-ups, email & WhatsApp outreach. Installable PWA.",
  applicationName: "Arceus CRM",
  keywords: ["CRM", "sales", "pipeline", "leads", "WhatsApp", "email", "PWA", "team"],
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-96.png", sizes: "96x96", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Arceus CRM",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: "#059669",
  width: "device-width",
  initialScale: 1,
  // maximumScale intentionally NOT set: pinch-zoom stays available (WCAG 1.4.4)
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        {children}
        <Toaster />
      </body>
    </html>
  );
}
