"use client";
import { useState } from "react";
import type { SavedPythonModel } from "@/lib/personal/python-model";
import styles from "./python.module.css";

type Props = {
  saved: SavedPythonModel | null; issue: string; ready: boolean; locked: boolean;
  active: boolean; name: string; setName: (name: string) => void;
  action: "save" | "restore" | "delete" | null; message: string;
  onSave: () => void; onRestore: () => void; onDelete: () => void;
};
export default function SavedModelPanel(p: Props) {
  const [confirm, setConfirm] = useState<"save" | "delete" | null>(null);
  return <section className={styles.examplePanel} aria-label="내 모델 보관함">
    <h3>다음에도 바로 쓰는 내 모델</h3>
    <p>학습한 가중치와 분류 함수를 이 브라우저에 1개 저장해요. 다음 접속에는 불러온 뒤 내 사진을 바로 예측할 수 있어요.</p>
    <label className="field-label" htmlFor="saved-model-name">모델 이름</label><input id="saved-model-name" className="learn-input" value={p.name} onChange={e => p.setName(e.target.value)} maxLength={60} disabled={p.locked}/>
    {p.saved && <div className={styles.savedCard}><strong>{p.saved.name}</strong><span>저장일 {new Date(p.saved.savedAt).toLocaleString("ko-KR")}</span><span>저장 당시 학습 {p.saved.result.trainCorrect}/100 · 검증 {p.saved.result.valCorrect}/100</span></div>}
    {p.ready && !p.saved && !p.issue && <p>저장한 모델이 아직 없어요.</p>}
    <div className="button-row"><button className="learn-primary" disabled={p.locked || !p.ready || !p.active || !p.name.trim()} onClick={() => { if (p.saved || p.issue) setConfirm("save"); else p.onSave(); }}>모델 저장</button><button className="learn-secondary" disabled={p.locked || !p.saved} onClick={p.onRestore}>저장한 모델 불러오기</button><button className="learn-secondary" disabled={p.locked || !p.ready || (!p.saved && !p.issue)} onClick={() => setConfirm("delete")}>저장본 삭제</button></div>
    {confirm && <div className={styles.confirm} role="group" aria-label="저장 모델 변경 확인"><p>{confirm === "save" ? "기존 저장본을 현재 학습한 모델로 바꿀까요? 저장에 실패하면 기존 저장본을 유지해요." : "이 브라우저의 저장본을 삭제할까요? 현재 화면에서 실행 중인 모델은 페이지를 떠날 때까지 사용할 수 있어요."}</p><div className="button-row"><button className="learn-primary" disabled={p.locked} onClick={() => { setConfirm(null); if (confirm === "save") p.onSave(); else p.onDelete(); }}>{confirm === "save" ? "현재 모델로 덮어쓰기" : "저장본 삭제 확인"}</button><button className="learn-secondary" disabled={p.locked} onClick={() => setConfirm(null)}>취소</button></div></div>}
    <p role="status">{p.action === "save" ? "학습된 모델을 저장하고 있어요…" : p.action === "restore" ? "저장한 모델을 불러오고 있어요. 재학습하지 않아요…" : p.action === "delete" ? "저장본을 삭제하고 있어요…" : p.message}</p>
    {p.issue && <p role="alert" className={styles.error}>{p.issue}</p>}
    <p className="lesson-note">같은 PC·브라우저·주소에서만 불러올 수 있어요. 브라우저 데이터를 지우거나 비공개 창을 닫으면 저장본이 사라질 수 있어요. 원본 사진은 저장하지 않으며, 실행 환경을 불러올 때 인터넷이 필요할 수 있어요.</p>
  </section>;
}
