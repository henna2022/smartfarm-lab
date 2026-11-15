// ━━━ smartfarm-lab.com 첫 화면(2026-11-15 본인): 개인·기관·학생·선생님 네 갈래 고르기 + 둘러보기 영상 ━━━
//   각 갈래는 따로 주소를 쓴다(lib/site.ts). proxy 가 smartfarm-lab.com/ 를 이 화면으로 다시 쓴다.
import { headers } from "next/headers";
import Link from "next/link";
import { ArrowRight, Sprout } from "lucide-react";
import { areaUrl, type Area } from "@/lib/site";
import { TourSection } from "./TourSection";
import styles from "./start.module.css";

const CHOICES: { area: Exclude<Area, "test">; name: string; desc: string }[] = [
  { area: "personal", name: "개인", desc: "키트로 혼자 배워요" },
  { area: "org", name: "기관", desc: "기관 관리자: 선생님 초대와 자리 코드" },
  { area: "student", name: "학생", desc: "선생님이 알려 준 수업 코드로 들어가요" },
  { area: "teacher", name: "선생님", desc: "수업 현황과 전자칠판" },
];

export default async function Start() {
  const host = (await headers()).get("host") ?? "";
  return (
    <main lang="ko" className={styles.page}>
      <div className={styles.entry}>
        <header className={styles.head}>
          <div className={styles.brand}>
            <span className={styles.brandIcon}><Sprout size={24} aria-hidden="true" /></span>
            <h1>스마트팜 실습실</h1>
          </div>
          <p>어떻게 들어오셨나요?</p>
        </header>
        <nav aria-label="들어가기" className={styles.choices}>
          {CHOICES.map((c) => (
            <Link key={c.area} href={areaUrl(host, c.area)} className={styles.choice}>
              <span className={styles.choiceHeading}>
                <strong>{c.name}</strong>
                <ArrowRight size={18} aria-hidden="true" />
              </span>
              <span className={styles.choiceDescription}>{c.desc}</span>
            </Link>
          ))}
        </nav>
      </div>
      <TourSection />
    </main>
  );
}
