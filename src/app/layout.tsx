import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { Fraunces, Outfit } from "next/font/google";
import { APP_NAME, APP_TAGLINE } from "@/config/app";
import { Disclaimer } from "@/components/Disclaimer";
import "./globals.css";

const display = Fraunces({ subsets: ["latin"], variable: "--font-display" });
const sans = Outfit({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: APP_NAME,
  description: APP_TAGLINE,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#10241c",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable}`}>
      <body>
        <div className="pk-shell">
          <main>{children}</main>
          <footer className="pk-foot">
            <Disclaimer />
            <p>
              <a href="/privacy">Privacy</a>
            </p>
          </footer>
        </div>
      </body>
    </html>
  );
}
