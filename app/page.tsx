import type { Metadata } from "next";
import { XiangqiGame } from "./components/XiangqiGame";

export const metadata: Metadata = {
  title: "小小棋營｜3D Q版中國象棋",
  description: "立體 9×10 中國象棋：可旋轉棋盤、14 類 Q 版立體角色，支援電腦對戰、同機雙人與連線房間。",
};

export default function Home() {
  return <XiangqiGame />;
}
