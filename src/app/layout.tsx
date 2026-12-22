import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "DuysDataHub | Ghana data bundles & AFA",
  description: "Buy mobile data bundles and AFA registration for Ghana networks.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <div className="topbar">
          <div className="container flex items-center justify-between">
            <Link href="/" className="flex items-center gap-3 no-underline">
              <span className="brand-mark">D</span>
              <span className="text-lg font-extrabold tracking-tight text-[#15241d]">DuysDataHub</span>
            </Link>
            <nav className="flex items-center gap-6 text-sm font-semibold text-[#53645a]">
              <Link className="hover:text-[#087147]" href="/docs">API docs</Link>
              <Link className="hover:text-[#087147]" href="/portal">Partner portal</Link>
            </nav>
          </div>
        </div>
        {children}
        <footer className="border-t border-[#e8eee9] py-8 text-sm text-[#64746b]">
          <div className="container flex flex-wrap items-center justify-between gap-3">
            <span>© {new Date().getFullYear()} DuysDataHub</span>
            <span>Secure checkout · Ghana networks · Non-refundable after submission</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
