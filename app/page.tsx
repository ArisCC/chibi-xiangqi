import type { Metadata } from "next";
import { PrototypeLab } from "./components/PrototypeLab";

export const metadata: Metadata = {
  title: "紅帥三角色實戰｜Q版擬人化象棋",
  description: "在 9×10 真實交叉線棋盤上操作紅帥與黑卒，驗證九宮規則、逐幀腳底 anchor、攻擊與被吃 commit。",
};

export default function Home() {
  return <PrototypeLab />;
}
