import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { BrandLogo } from "./brand-logo";
import { FloatingHelp } from "./floating-help";
import { ThemeProvider, ThemeToggle } from "./theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "DuysDataHub | Ghana data bundles & AFA",
  description: "Buy mobile data bundles and AFA registration for Ghana networks.",
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
    shortcut: "/favicon.svg",
    apple: "/favicon.svg",
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <ThemeProvider>
        <div className="topbar">
          <div className="container flex items-center justify-between">
            <Link href="/" className="flex items-center no-underline">
              <BrandLogo width={210} height={52} className="site-brand-logo" priority />
            </Link>
            <nav className="flex items-center gap-6 text-sm font-semibold text-[#53645a]">
              <ThemeToggle />
              <Link className="hover:text-[#087147]" href="/docs">API docs</Link>
              <Link className="hover:text-[#087147]" href="/portal">Partner portal</Link>
            </nav>
          </div>
        </div>
        {children}
        <FloatingHelp />
        <footer className="border-t border-[#e8eee9] py-8 text-sm text-[#64746b]">
          <div className="container flex flex-wrap items-center justify-between gap-3">
            <span>© {new Date().getFullYear()} DuysDataHub</span>
            <span>Secure checkout · Ghana networks · Non-refundable after submission</span>
          </div>
        </footer>
        </ThemeProvider>
      </body>
    </html>
  );
}
