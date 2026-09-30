import type { Metadata } from "next";
import { Hanken_Grotesk } from "next/font/google";
import "./globals.css";
import {
  APP_NAME,
  APPEARANCE_ATTRIBUTE,
  APPEARANCE_STORAGE_KEY,
  paperCss,
} from "@/components/settings";

const hankenGrotesk = Hanken_Grotesk({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://eshaanm.net";

const DESCRIPTION =
  "The camera that only captures change. It draws only what moves between frames, encouraging slower, more attentive seeing.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: APP_NAME,
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: APP_NAME,
    title: APP_NAME,
    description: DESCRIPTION,
  },
  twitter: { card: "summary_large_image" },
};

/*
 * Runs before first paint. A visitor who chose dark gets the attribute the
 * component's stylesheet reads, and a black first frame, instead of a white
 * frame that turns black once React has loaded.
 */
const appearanceInitializer = `
  (() => {
    try {
      const root = document.documentElement;
      const dark = window.localStorage.getItem(${JSON.stringify(APPEARANCE_STORAGE_KEY)}) === "dark";
      if (dark) root.setAttribute(${JSON.stringify(APPEARANCE_ATTRIBUTE)}, "dark");
      root.style.backgroundColor = dark ? ${JSON.stringify(paperCss("dark"))} : ${JSON.stringify(paperCss("light"))};
      root.style.colorScheme = dark ? "dark" : "light";
    } catch {}
  })();
`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={hankenGrotesk.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: appearanceInitializer }} />
      </head>
      <body
        style={{
          display: "flex",
          flexDirection: "column",
          height: "100dvh",
          overflow: "hidden",
        }}
      >
        {children}
      </body>
    </html>
  );
}
