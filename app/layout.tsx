import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "可玩炮局｜Q版擬人化象棋",
  description: "在 9×10 真實交叉線棋盤上操作紅炮，驗證合法 move、rocket-capture 與 deterministic AnimationCommand。",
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
