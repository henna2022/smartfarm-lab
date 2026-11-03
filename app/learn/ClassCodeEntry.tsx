"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, GraduationCap } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { getLabCode } from "@/lib/v2/labMode";
import { getRoomSession } from "@/lib/v2/roomSession";

// ━━━ 첫 화면 「학교·기관 수업인가요?」 → 수업 코드 → /k/코드 (reference/FIRST_PAGE.md) ━━━
//   ▸ 개인 화면이라 학교 API 를 부르지 않는다. 형식만 보고 /k/코드 로 이동하면, 기관이 없을 때의
//     안내는 /k 화면이 이미 보여 준다(e2e/personal-connection.spec.ts 가 개인 화면의 학교 API 호출을 막는다).
//   ▸ 기관 코드는 supabase/v2/schema.sql institutions.code 와 같은 형식. 키트 코드(SF+32자)는 길이로 겹치지 않는다.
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

export function ClassCodeEntry({ open, onToggle, today }: { open: boolean; onToggle: () => void; today: { code: string; room: number } | null }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<"format" | "kit" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const hintId = useId();
  const errorId = useId();

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  if (today)
    return (
      <div className="class-entry" id="class-entry">
        <Link className="class-entry-line" href={`/k/${today.code}`}>
          <GraduationCap size={18} aria-hidden="true" />
          <span>{today.code} 실습실 · {today.room}번 방으로 돌아가기</span>
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </div>
    );

  return (
    <div className="class-entry" id="class-entry">
      <button type="button" className="class-entry-line" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
        <GraduationCap size={18} aria-hidden="true" />
        <span>학교·기관 수업인가요?</span>
        <b>수업 코드로 들어가기</b>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
      <form
        id={panelId}
        hidden={!open}
        className="class-entry-form"
        onSubmit={(e) => {
          e.preventDefault();
          const raw = value.trim();
          const code = raw.toLowerCase();
          if (INST_CODE.test(code)) router.push(`/k/${code}`);
          else setError(/^sf/i.test(raw) ? "kit" : "format");
        }}
      >
        <label htmlFor={`${panelId}-code`}>수업 코드</label>
        <div className="class-entry-row">
          <input
            ref={input}
            id={`${panelId}-code`}
            className="learn-input"
            value={value}
            onChange={(e) => { setValue(e.target.value); setError(null); }}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={40}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${hintId} ${errorId}` : hintId}
          />
          <button type="submit">입장하기</button>
        </div>
        <p id={hintId} className="class-entry-hint">선생님이 알려 준 코드예요</p>
        {error && (
          <p id={errorId} role="alert" className="class-entry-error">
            {error === "kit" ? (
              <>키트 코드예요. <Link href="/learn/kit">내 키트 연결로 갈까요?</Link></>
            ) : (
              "수업 코드를 다시 확인해 주세요. 선생님이 알려 준 코드예요."
            )}
          </p>
        )}
      </form>
    </div>
  );
}
