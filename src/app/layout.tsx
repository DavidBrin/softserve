import type { Metadata, Viewport } from "next";
import { Barlow } from "next/font/google";
import "./globals.css";

// Barlow is drawn from machine plates and road signs: the lettering found on an appliance panel.
const barlow = Barlow({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-panel", display: "swap" });

export const metadata: Metadata = {
  title: "softserve",
  description: "Describe a small program, watch AI agents build and test it, try it, and download the folder.",
};
export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#d9e2e5" }, { media: "(prefers-color-scheme: dark)", color: "#1c282e" }],
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={barlow.variable}><body>{children}</body></html>;
}
