import type { Metadata, Viewport } from "next";
import { Montserrat, Noto_Sans_JP } from "next/font/google";
import "./globals.css";

const noto = Noto_Sans_JP({ variable: "--font-noto", weight: ["400", "500", "700", "900"], preload: false });
const montserrat = Montserrat({ variable: "--font-mont", subsets: ["latin"], weight: ["500", "700", "900"] });

export const metadata: Metadata = {
  title: "Sotto（仮）｜好きな子が、話しはじめる。",
  description: "フィギュアにも、ぬいぐるみにも。小さな Sotto をそばに置くだけで、好きな子が話し相手になる（試作）",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#FAFAF8" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" className={`${noto.variable} ${montserrat.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
