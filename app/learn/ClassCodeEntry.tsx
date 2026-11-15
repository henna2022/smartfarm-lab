"use client";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { primary } from "@/app/k/_ui";
import { getLabCode } from "@/lib/v2/labMode";
import { getRoomSession } from "@/lib/v2/roomSession";

// ━━━ 학생 주소 첫 화면(app/k/page.tsx)의 수업 코드 → /k/코드 (reference/FIRST_PAGE.md, 2026-11-15 개인 입장에서 떼어 옴) ━━━
//   ▸ 학교 API 를 부르지 않는다. 형식만 보고 /k/코드 로 이동하면, 기관이 없을 때의
//     안내는 /k 화면이 이미 보여 준다(e2e/personal-connection.spec.ts 가 개인 화면의 학교 API 호출을 막는다).
//   ▸ 기관 코드는 supabase/v2/schema.sql institutions.code 와 같은 형식. 키트 코드는 하이픈 4-4(AB2C-DE34)로 적혀 있어
//     하이픈이 있으면 키트 칸으로 안내한다. 하이픈 없이 넣은 8자는 수업 코드 형식과 겹쳐 /k 로 간다.
const INST_CODE = /^[a-z0-9]{3,12}$/;

/** 오늘 이 브라우저에 들어간 기관·방(브라우저 저장소만 읽는다) */
export function useTodayClass() {
  const [today, setToday] = useState<{ code: string; room: number } | null>(null);
  useEffect(() => {
    const code = getLabCode();
    const s = code ? getRoomSession(code) : null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 방 토큰은 하이드레이션 뒤 브라우저 저장소에서 읽는다
    setToday(code && s ? { code, room: s.room } : null);
  }, []);
  return today;
}

export function ClassCodeForm() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<"format" | "kit" | null>(null);
  const id = useId();
  return (
    <form
      className="w-full max-w-md text-left"
      onSubmit={(e) => {
        e.preventDefault();
        const raw = value.trim();
        const code = raw.toLowerCase();
        if (INST_CODE.test(code)) router.push(`/k/${code}`);
        else setError(/^[a-z0-9]{4}-[a-z0-9]{4}$/i.test(raw) ? "kit" : "format");
      }}
    >
      <label htmlFor={`${id}-code`} className="text-lg font-bold">수업 코드</label>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row">
        <input
          id={`${id}-code`}
          className="min-h-12 min-w-0 flex-1 rounded-lg border-2 border-line bg-surface px-4 text-xl font-semibold focus-visible:border-primary-normal focus-visible:outline-none aria-[invalid=true]:border-red"
          value={value}
          onChange={(e) => { setValue(e.target.value); setError(null); }}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={40}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
        />
        <button type="submit" className={primary}>입장하기</button>
      </div>
      <p id={`${id}-hint`} className="mt-3 text-label-neutral">선생님이 알려 준 코드예요</p>
      {error && (
        <p id={`${id}-error`} role="alert" className="class-entry-error mt-2 font-semibold text-red">
          {error === "kit"
            ? "키트 코드예요. 개인 학습 주소(personal.smartfarm-lab.com)에서 넣어 주세요."
            : "수업 코드를 다시 확인해 주세요. 선생님이 알려 준 코드예요."}
        </p>
      )}
    </form>
  );
}
