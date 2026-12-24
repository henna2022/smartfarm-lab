// ━━━ smartfarm-lab.com 첫 화면(2026-11-15 본인): 개인·기관·학생·선생님 네 갈래 고르기 + 둘러보기 영상 ━━━
//   각 갈래는 따로 주소를 쓴다(lib/site.ts). proxy 가 smartfarm-lab.com/ 를 이 화면으로 다시 쓴다.
import { headers } from "next/headers";
import { StartEntry } from "./StartEntry";
import { TourSection } from "./TourSection";
import styles from "./start.module.css";

export default async function Start() {
  const host = (await headers()).get("host") ?? "";
  return (
    <main className={styles.page}>
      <StartEntry host={host} />
      <TourSection />
    </main>
  );
}
