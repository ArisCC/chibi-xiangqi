import type { Metadata } from "next";
import { XiangqiGame } from "./components/XiangqiGame";

export const metadata: Metadata = {
  title: "小小棋營｜Q版擬人化中國象棋",
  description: "完整 9×10 中國象棋：單機 AI、授權連線房間與 14 類正式 Q 版角色。",
};

export default function Home() {
  return <XiangqiGame />;
}
