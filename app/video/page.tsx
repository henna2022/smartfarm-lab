import type { Metadata } from "next";
import ExpoPlayer from "./ExpoPlayer";

export const metadata: Metadata = {
  title: "스마트팜 실습실 · 전시 영상",
};

export default function ExpoPage() {
  return <ExpoPlayer />;
}
