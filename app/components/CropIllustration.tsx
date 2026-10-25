import type { CropId } from "@/lib/crops";

/** 직접 그린 작물 그림. 외부 이미지·이모지 폰트에 의존하지 않는다. */
export function CropIllustration({ cropId, className = "h-16 w-16" }: { cropId: CropId; className?: string }) {
  const green = "#39734b", light = "#8fbc73", pale = "#d6e5b8", stem = "#4e7953";
  return <svg viewBox="0 0 120 120" className={className} aria-hidden="true" focusable="false" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="60" cy="106" rx="36" ry="5" fill="#20492f" opacity=".08" />
    {cropId === "lettuce" && <>
      <path d="M59 100C35 98 18 81 23 67 9 54 22 35 35 39 30 19 54 15 62 28 75 13 94 27 89 42 109 43 110 62 96 71 101 88 79 101 59 100Z" fill={green}/>
      <path d="M59 101C37 91 32 72 39 60 29 47 45 36 56 43 59 27 79 34 78 48 94 51 87 70 78 75 80 90 68 97 59 101Z" fill={light}/>
      <path d="M60 98 60 48M60 80 43 65M60 72 76 57M60 91 78 80" stroke={pale} strokeWidth="3"/>
    </>}
    {cropId === "bok-choy" && <>
      <path d="M54 97C40 86 32 66 36 46L51 43C48 64 57 74 60 90 67 72 73 58 70 42L86 46C87 68 75 90 65 99Z" fill="#e5eed6" stroke="#bdcfaa" strokeWidth="2"/>
      <path d="M42 59C20 52 14 34 23 24 36 13 51 26 54 40 57 53 49 61 42 59Z" fill={green}/>
      <path d="M75 58C61 50 64 26 78 20 98 12 107 31 99 44 91 56 81 61 75 58Z" fill={light}/>
      <path d="M60 80C49 63 48 49 56 40 68 30 77 43 73 56 68 65 66 70 60 80Z" fill={green}/>
      <path d="m42 51-12-20m48 18 12-19M60 69l4-20" stroke={pale} strokeWidth="2"/>
    </>}
    {cropId === "basil" && <>
      <path d="M60 102V34" stroke={stem} strokeWidth="4"/>
      <path d="M59 83C30 91 18 71 22 58 44 50 61 63 59 83Z" fill={green}/>
      <path d="M61 71C88 78 103 60 97 47 75 42 60 51 61 71Z" fill={light}/>
      <path d="M59 55C36 61 27 43 33 30 49 28 62 40 59 55Z" fill={light}/>
      <path d="M61 43C48 31 52 15 62 11 75 23 74 35 61 43Z" fill={green}/>
      <path d="m29 65 30 18m2-12 27-17m-29 1L39 37" stroke={pale} strokeWidth="2"/>
    </>}
    {cropId === "mint" && <>
      <path d="m58 101 5-65" stroke={stem} strokeWidth="4"/>
      <path d="m59 81-14 4-6-5-9-1-2-8-8-6 4-7-3-10 10 1 6-6 8 6 9 1 1 10 7 8Z" fill={green}/>
      <path d="m63 67 12 4 6-5 9-1 2-8 8-6-4-7 3-10-10 1-6-6-8 6-9 1-1 10-7 8Z" fill={light}/>
      <path d="m62 43-12-8 2-7-3-8 8-3 6-8 5 8 9 4-4 8 1 7Z" fill={green}/>
      <path d="m30 55 29 26m-15-23-2 10m23-4 25-24M76 45l1 11M62 35l1-15" stroke={pale} strokeWidth="2"/>
    </>}
    {cropId === "strawberry" && <>
      <path d="M60 99C44 98 21 66 25 47 28 31 46 29 60 36 76 27 94 34 96 49 97 68 75 99 60 99Z" fill="#cd5750" stroke="#b54843" strokeWidth="2"/>
      <path d="m59 42-22-4 12-8-3-13 16 10 14-12-2 17 14 8-20 4-7 13Z" fill={green}/>
      <path d="M61 29q-4-13 6-19" stroke={stem} strokeWidth="4"/>
      {[ [39,51],[57,61],[79,51],[39,69],[74,70],[55,82],[61,47] ].map(([x,y]) => <path key={`${x}-${y}`} d={`m${x} ${y} 1 4`} stroke="#f5d9a0" strokeWidth="3"/>)}
    </>}
    {cropId === "cherry-tomato" && <>
      <path d="M59 14v19m0-8-23 20m23-13 25 22" stroke={stem} strokeWidth="4"/>
      <circle cx="37" cy="65" r="26" fill="#cf5844" stroke="#b94a38" strokeWidth="2"/>
      <circle cx="81" cy="80" r="23" fill="#e87b50" stroke="#cc6245" strokeWidth="2"/>
      <path d="m36 39-8 13 10-4 11 6-5-13m37 15-12 11 12-4 10 8-4-14" fill={green} stroke={green} strokeWidth="2"/>
      <path d="M22 65q1-10 8-13m38 29q0-8 7-13" stroke="#f4ae86" strokeWidth="4"/>
    </>}
    {cropId === "radish-sprouts" && <>
      <path d="M22 87h76l-7 18H29Z" fill="#bb8e6a"/><path d="M25 89h70" stroke="#75543e" strokeWidth="4"/>
      <path d="M38 87V53m22 34V41m22 46V55" stroke="#dca9b4" strokeWidth="3"/>
      <path d="M38 59C20 59 18 43 25 40 37 38 41 49 38 59Z" fill={green}/>
      <path d="M38 57C39 40 52 38 57 44 57 54 47 60 38 57Z" fill={light}/>
      <path d="M60 44C44 43 39 25 48 23 61 23 64 35 60 44Z" fill={light}/>
      <path d="M60 43C62 26 76 21 82 28 85 40 69 47 60 43Z" fill={green}/>
      <path d="M82 60C67 59 62 45 70 41 81 39 86 51 82 60Z" fill={green}/>
      <path d="M82 59C86 44 98 40 104 47 104 58 91 64 82 59Z" fill={light}/>
    </>}
    {cropId === "kidney-bean" && <>
      <path d="M57 99C53 81 67 75 64 55V32" stroke={stem} strokeWidth="4"/>
      <path d="M64 51C41 57 28 39 33 28 51 23 65 35 64 51Z" fill={green}/>
      <path d="M65 39C65 21 82 14 93 20 95 37 79 45 65 39Z" fill={light}/>
      <path d="M48 101C30 111 15 98 23 85 31 72 47 77 44 87 41 93 53 92 48 101Z" fill="#9d5c58" stroke="#814944" strokeWidth="2"/>
      <path d="M74 95C63 76 77 63 90 70 104 78 98 95 89 91 83 87 83 103 74 95Z" fill="#bb7770" stroke="#9d5c58" strokeWidth="2"/>
      <path d="M34 88q-5 5 0 8m45-17q-4 4 1 8" stroke="#ead1b6" strokeWidth="3"/>
    </>}
  </svg>;
}
