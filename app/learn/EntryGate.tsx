"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { ArrowRight, Sprout } from "lucide-react";
import { formatKitCode, KIT_CODE_PATTERN, normalizeKitCode } from "@/lib/personal/types";
import { api } from "./kit/KitConnection";
import { ClassCodeEntry } from "./ClassCodeEntry";
import { TourDialog } from "./TourDialog";

// ━━━ 입장 화면 (reference/FIRST_PAGE.md, 2026-11-03 본인 결정) ━━━
//   ▸ 개인: 키트 연결코드를 확인해야 개인 학습 화면이 열린다. 확인 결과는 /api/personal/session 의
//     30일 쿠키라 이 브라우저가 기억한다. 칸 이름·버튼·오류 문구는 /learn/kit 의 키트 연결과 같다.
//   ▸ 학교·기관: 「학교·기관 수업인가요?」 → 수업 코드 → /k/코드 (학교 API 는 /k 가 부른다)
export function EntryGate({ onEntered }: { onEntered: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [classOpen, setClassOpen] = useState(false);
  const id = useId();

  async function enter(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!KIT_CODE_PATTERN.test(normalizeKitCode(code))) { setError("키트 연결코드 8자리 전체를 입력해 주세요."); return; }
    setBusy(true);
    try {
      await api("POST", { code: normalizeKitCode(code) });
      const session = await api();
      if (session.device) onEntered();
      else setError("연결코드가 맞지 않거나 사용할 수 없는 키트예요.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "연결을 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="entry-gate" lang="ko">
      <main id="learning-content" className="entry-gate-main">
        <div className="entry-gate-brand"><span className="brand-icon"><Sprout size={24} aria-hidden="true" /></span><span>스마트팜 실습실<small>SMARTFARM LAB</small></span></div>
        <h1>스마트팜 실습실에 들어가기</h1>
        <p className="entry-gate-intro">키트에 들어 있는 연결코드를 넣으면 내 학습 공간이 열려요.</p>
        <form className="entry-gate-form" onSubmit={enter} aria-busy={busy}>
          <label htmlFor={`${id}-kit`}>키트 연결코드</label>
          <div className="class-entry-row">
            <input id={`${id}-kit`} className="learn-input" type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={20}
              placeholder="XXXX-XXXX" value={code} onChange={(e) => { setCode(formatKitCode(e.target.value)); setError(""); }}
              aria-invalid={error ? true : undefined} aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`} disabled={busy} />
            <button type="submit" disabled={busy}>내 키트 확인<ArrowRight size={17} aria-hidden="true" /></button>
          </div>
          <p id={`${id}-help`} className="class-entry-hint">키트 상자에 들어 있는 8자리 코드예요. 한 번 확인하면 이 브라우저가 30일 동안 기억해요.</p>
          {error && <p id={`${id}-error`} role="alert" className="class-entry-error">{error}</p>}
        </form>
        <ClassCodeEntry open={classOpen} onToggle={() => setClassOpen((o) => !o)} />
        <p className="entry-gate-teacher"><Link href="/t">선생님 로그인 ›</Link></p>
        <TourDialog />
      </main>
    </div>
  );
}
