"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, ChevronRight, FlaskConical, LayoutDashboard, Leaf, LogOut, NotebookPen, Package, Sprout } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { isStorageLimited, useStorageLimited } from "@/lib/sim";
import { LESSONS, updateLearning, useLearning } from "@/lib/learning";
import { getCrop, getCropLesson } from "@/lib/crops";
import { CropIllustration } from "@/app/components/CropIllustration";
import { PlantSetup } from "./PlantSetup";
import { useTodayClass } from "./ClassCodeEntry";
import { EntryGate } from "./EntryGate";
import { api as kitSession } from "./kit/KitConnection";

export function LearnShell({ children, title = "나의 학습" }: { children: React.ReactNode; title?: string }) {
  const path = usePathname();
  const router = useRouter();
  const progress = useLearning();
  const limited = useStorageLimited();
  const [editing, setEditing] = useState(false);
  // 입장: 키트 연결코드로 연 세션(쿠키)이 있어야 개인 화면을 연다. 없으면 입장 화면,
  //   오늘 학교 방 토큰이 있으면 그 기관 입장(/k/코드)으로 보낸다 (reference/FIRST_PAGE.md)
  const [entry, setEntry] = useState<"checking" | "gate" | "in">("checking");
  const today = useTodayClass();
  useEffect(() => {
    let alive = true;
    kitSession().then((s) => alive && setEntry(s.device ? "in" : "gate"), () => alive && setEntry("gate"));
    return () => { alive = false; };
  }, []);
  useEffect(() => { if (entry === "gate" && today) router.replace(`/k/${today.code}`); }, [entry, today, router]);
  const leave = () => { void kitSession("DELETE").catch(() => {}).finally(() => setEntry("gate")); };
  const choosing = !progress.plant || editing;
  const crop = progress.plant ? getCrop(progress.plant.cropId) : null;
  const mainRef = useRef<HTMLElement>(null);
  const wasChoosing = useRef(false);
  useEffect(() => {
    if (wasChoosing.current && !choosing) {
      const heading = mainRef.current?.querySelector("h1");
      if (heading) { heading.tabIndex = -1; heading.focus(); }
    }
    wasChoosing.current = choosing;
  }, [choosing]);
  useEffect(() => { isStorageLimited(); }, []);
  if (entry !== "in") return entry === "gate" && !today ? <EntryGate onEntered={() => setEntry("in")} /> : <div className="learn-app" lang="ko" aria-busy="true" />;
  // 「나의 학습」은 /learn(= /). test·첫 화면 주소에서는 「/」가 다른 화면이라 /learn 으로 건다(lib/site.ts)
  const links = [{ href: "/learn", name: "나의 학습", Icon: LayoutDashboard }, { href: "/learn/kit", name: "내 키트 준비", Icon: Package }, { href: "/learn/journal", name: "학습 기록", Icon: NotebookPen }];
  return <div className="learn-app" lang="ko">
    <a className="learn-skip" href="#learning-content">본문으로 바로가기</a>
    <aside className="learn-sidebar">
      <Link href="/learn" className="learn-brand"><span className="brand-icon"><Sprout size={24} /></span><span>스마트팜 실습실<small>SMARTFARM LAB</small></span></Link>
      <div className="workspace-label">나만의 작은 연구실</div>
      <nav aria-label="개인 학습 메뉴">{links.map(({href,name,Icon}) => { const on = path === href || (href === "/learn" && path === "/"); return <Link key={href} href={href} aria-current={on ? "page" : undefined} className={on ? "active" : ""}><Icon size={19}/>{name}{on && <ChevronRight size={15}/>}</Link>; })}</nav>
      <div className="sidebar-course"><span className="eyebrow">MY JOURNEY</span><Sprout size={25}/><strong>작은 실험이<br/>큰 가능성으로.</strong><p>나만의 속도로 한 단계씩<br/>스마트팜을 완성해 보세요.</p><div className="learn-progress"><span style={{width:`${progress.completed.length/LESSONS.length*100}%`}}/></div><small>{progress.completed.length} / {LESSONS.length} 미션 완료</small></div>
      <div className="sidebar-bottom"><button type="button" onClick={leave}><LogOut size={19}/><span>나가기<small>다른 코드로 들어가기</small></span><ChevronRight size={15}/></button><span>관찰하고, 연결하고, 성장하기.</span></div>
    </aside>
    <div className="learn-body"><header className="learn-header"><span><BookOpen size={16}/> 개인 학습 <ChevronRight size={14}/><b>{title}</b></span><button type="button" className="mobile-classroom" onClick={leave}>나가기<ChevronRight size={13}/></button><span className="personal-tag"><span/> {limited ? "임시 저장 · 새로고침 주의" : "내 브라우저에 저장"}</span></header>{limited && <p role="status" className="feedback">이 브라우저는 저장이 제한되어 새로고침하면 진행이 사라질 수 있어요. 학습 기록에서 기록을 내려받아 보관하세요.</p>}<main ref={mainRef} id="learning-content" className="learn-main">
      {choosing ? <PlantSetup initial={progress.plant} onSave={plant => { updateLearning({ plant }); setEditing(false); }} onCancel={progress.plant ? () => setEditing(false) : undefined} /> : <>
        {crop && progress.plant && <section className="personal-plant" aria-label="내 작물 정보">
          <div className="personal-plant-info"><CropIllustration cropId={crop.id} className="h-14 w-14 shrink-0" /><div><p>내 작물 · <strong>{crop.name.ko}</strong></p></div></div>
          <button type="button" onClick={() => setEditing(true)}>작물 변경</button>
          {getCropLesson(crop.id).usesExample && <p className="personal-plant-note">AI 학습은 딸기 예제로 진행해요. 결과는 내 작물의 진단이 아니에요.</p>}
        </section>}
        {children}
      </>}
    </main><footer className="learn-footer"><span><Leaf size={14}/> SMARTFARM LAB · 2026</span><span>본 교육 프로그램 제작 · MAKENEW</span><Link href="/t">선생님 로그인 ›</Link><span><FlaskConical size={14}/> 배우는 만큼 자라는 나의 농장</span></footer></div>
  </div>;
}

export function FarmIllustration({ light = true }: { light?: boolean }) {
  return <svg className="farm-art" viewBox="0 0 520 330" role="img" aria-label="센서와 LED를 갖춘 작은 스마트팜 키트 일러스트">
    <defs><linearGradient id="farmGlass" x2="0" y2="1"><stop stopColor="var(--color-surface)" stopOpacity=".75"/><stop offset="1" stopColor="var(--color-sub-normal)" stopOpacity=".25"/></linearGradient><linearGradient id="farmLeaf"><stop stopColor="var(--color-primary-normal)"/><stop offset="1" stopColor="var(--color-primary-strong)"/></linearGradient></defs>
    <ellipse cx="271" cy="285" rx="191" ry="25" fill="var(--color-primary-deep)" opacity=".07"/>
    <path d="M103 130 264 44 427 126v135L266 318 103 260Z" fill="var(--color-sub-normal)" opacity=".65"/>
    <path d="M110 129 266 52 420 128 266 207Z" fill="var(--color-surface)" stroke="var(--color-sub-muted)" strokeWidth="3"/>
    <path d="m110 129 156 78v93l-156-56Z" fill="url(#farmGlass)" stroke="var(--color-sub-muted)" strokeWidth="3"/>
    <path d="m266 207 154-79v117l-154 55Z" fill="url(#farmGlass)" stroke="var(--color-sub-muted)" strokeWidth="3"/>
    <path d="M110 244 266 300 420 245v20l-154 56-156-57Z" fill="var(--color-sub-muted)"/>
    <path d="m125 239 141 51 139-47-143-58Z" fill="var(--color-label-subtitle)"/><path d="m133 236 133 46 130-40-133-51Z" fill="var(--color-dark-bg)"/>
    <g stroke="var(--color-primary-normal)" strokeWidth="5" fill="none"><path d="M143 141v102M266 57v135M390 143v100"/><path d="m144 138 122-61 125 61"/></g>
    <path d="m174 131 88-45 94 46-91 46Z" fill="var(--color-sub-normal)" stroke="var(--color-sub-muted)" strokeWidth="2"/><path d="m185 137 78 35 79-40" stroke={light ? "var(--color-code-value)" : "var(--color-sub-muted)"} strokeWidth="7" fill="none"/>
    {light && <path d="m187 144 75 31 78-34 29 90-106 43-98-38Z" fill="var(--color-code-value)" opacity=".13"/>}
    {[{x:196,y:237,s:1},{x:261,y:253,s:1.2},{x:324,y:232,s:0.9}].map(({x,y,s},i)=><g key={i} transform={`translate(${x} ${y}) scale(${s})`}><path d="M0 0Q-6-28 2-56" stroke="var(--color-primary-normal)" strokeWidth="4" fill="none"/><path d="M-1-21C-38-14-47-47-39-53-12-59 0-36-1-21M0-31C24-57 41-46 41-36 41-16 16-13 0-21M1-48C-17-61-10-83 0-88 20-76 19-60 1-48" fill="url(#farmLeaf)"/><path d="m-2-24-31-23M2-24l30-13" stroke="var(--color-dark-accent-light)" strokeWidth="1.5" fill="none"/></g>)}
    <path d="m329 246 31-10v-38l-31 11Z" fill="var(--color-primary-strong)"/><path d="m335 212 18-6v10l-18 6Z" fill="var(--color-dark-accent-light)"/><circle cx="340" cy="230" r="3" fill="var(--color-code-value)"/>
    <path d="M351 249q27 32 49 17v-35" stroke="var(--color-label-subtitle)" strokeWidth="4" fill="none"/>
    <rect x="394" y="208" width="16" height="22" rx="4" fill="var(--color-sub-normal)" stroke="var(--color-dark-accent)"/>
    <g fill="var(--color-primary-strong)" fontFamily="var(--font-pretendard), sans-serif" fontSize="10" letterSpacing="2"><text x="132" y="281" transform="rotate(20 132 281)">SMARTFARM / 01</text></g>
    <g fill="var(--color-surface)" stroke="var(--color-sub-muted)"><rect x="351" y="63" width="106" height="33" rx="9"/><rect x="51" y="173" width="111" height="33" rx="9"/></g><g fill="var(--color-primary-strong)" fontSize="11" fontFamily="var(--font-pretendard), sans-serif"><text x="364" y="84">● 센서로 관찰</text><text x="63" y="194">✦ 규칙으로 제어</text></g>
  </svg>;
}
