import { redirect } from "next/navigation";

// 교육용 앱은 바로 PC 실습실(control)로 진입한다. (마케팅 랜딩 없음)
export default function Home() {
  redirect("/control");
}
