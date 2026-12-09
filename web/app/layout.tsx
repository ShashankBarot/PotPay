import type { Metadata } from "next";
import { Red_Hat_Display, Red_Hat_Mono, Red_Hat_Text } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { TopBar } from "@/components/TopBar";
import { DemoPanel } from "@/components/DemoPanel";

const redHatDisplay = Red_Hat_Display({
  subsets: ["latin"],
  weight: ["600"],
  variable: "--font-rh-display",
  display: "swap",
});

const redHatText = Red_Hat_Text({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-rh-text",
  display: "swap",
});

const redHatMono = Red_Hat_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-rh-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "PotPay | Shared rent pots in rupees",
  description:
    "Roommates fund one monthly rent pot in rupees with zero network fees, and the landlord receives one verified payout on the due date.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${redHatDisplay.variable} ${redHatText.variable} ${redHatMono.variable}`}
    >
      <body>
        <Providers>
          <TopBar />
          <main className="app-shell">{children}</main>
          <DemoPanel />
        </Providers>
      </body>
    </html>
  );
}
