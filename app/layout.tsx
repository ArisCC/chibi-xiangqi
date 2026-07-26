import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "小小棋營｜Q版擬人化中國象棋",
  description: "在完整 9×10 棋盤上進行電腦對戰、同機雙人或連線對戰。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant">
      <body>{children}</body>
    </html>
  );
}
