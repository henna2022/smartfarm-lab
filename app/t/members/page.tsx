"use client";

// ━━━ A-01 선생님 관리: 소속·초대 표, 초대 링크와 확인 대화상자 ━━━
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ErrorNote, errorMessage, input, InstitutionPage, jsonBody, PageTitle, primary, request, secondary, type Institution } from "../_ui";
type Member = { user_id: string; email: string; role: string; created_at: string };
type Invitation = { id: string; email: string; role: string; expires_at: string; created_at: string };
type People = { members: Member[]; invitations: Invitation[] };
type Removal = { kind: "member" | "invitation"; id: string; email: string };
const errors = {
  LAST_ADMIN: "마지막 담당자",
  BAD_EMAIL: "이메일을 다시 확인해 주세요.",
  ALREADY_MEMBER: "이미 소속된 이메일입니다.",
  RATE_LIMITED: "잠시 뒤 다시 시도해 주세요.",
};
function Members({ institution }: { institution: Institution }) {
  const [people, setPeople] = useState<People | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("teacher");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [status, setStatus] = useState("");
  const [link, setLink] = useState("");
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [dialogError, setDialogError] = useState("");
  const [now, setNow] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const load = useCallback(async () => {
    const d = await request<People>(`/api/v2/admin/members?institution=${encodeURIComponent(institution.id)}`);
    setPeople(d);
    setNow(Date.now());
  }, [institution.id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 기관의 소속과 초대는 인증 확인 뒤 API에서 읽는다
    void load().catch((e) => setErr(errorMessage(e)));
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);
  const admins = people?.members.filter((m) => m.role === "admin").length ?? 0;
  async function invite(address: string, nextRole: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setErr("");
    setStatus("");
    setLink("");
    try {
      const d = await request<{ mailed: boolean; link: string }>(
        "/api/v2/admin/invitations",
        jsonBody("POST", { institution: institution.id, email: address.trim(), role: nextRole }),
      );
      if (!d.mailed) {
        setLink(d.link);
        setStatus("초대 링크를 만들었습니다.");
      } else setStatus("초대 메일을 보냈습니다.");
      await load();
    } catch (e) {
      setErr(errorMessage(e, errors));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void invite(email, role);
  }
  function confirmRemoval(target: Removal) {
    setRemoval(target);
    setDialogError("");
    dialog.current?.showModal();
  }
  async function remove() {
    if (!removal || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setDialogError("");
    setErr("");
    setStatus("");
    try {
      await request(
        `/api/v2/admin/${removal.kind === "member" ? "members" : "invitations"}`,
        jsonBody("DELETE", { institution: institution.id, ...(removal.kind === "member" ? { userId: removal.id } : { id: removal.id }) }),
      );
      dialog.current?.close();
      setRemoval(null);
      setStatus(removal.kind === "member" ? "소속에서 내보냈습니다." : "초대를 취소했습니다.");
      await load();
    } catch (e) {
      const message = errorMessage(e, errors);
      if (dialog.current?.open) setDialogError(message);
      else setErr(message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setStatus("초대 링크를 복사했습니다.");
    } catch {
      setErr("복사하지 못했습니다. 링크를 선택해 복사해 주세요.");
    }
  }
  return (
    <>
      <PageTitle title="선생님 관리" />
      {err && (
        <div className="mb-5">
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        <section className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface" aria-label="소속 선생님과 초대">
          <table className="w-full table-fixed text-left text-xs sm:text-sm">
            <caption className="sr-only">소속 선생님과 초대 현황</caption>
            <thead className="border-b border-line bg-fill-normal text-label-neutral">
              <tr>
                <th scope="col" className="w-[62%] px-3 py-4 sm:w-[43%] sm:px-5">
                  이메일
                </th>
                <th scope="col" className="hidden px-1 py-4 sm:table-cell sm:w-[15%]">
                  역할
                </th>
                <th scope="col" className="hidden px-1 py-4 sm:table-cell sm:w-[16%]">
                  상태
                </th>
                <th scope="col" className="px-1 py-4">
                  동작
                </th>
              </tr>
            </thead>
            <tbody>
              {!people ? (
                <tr>
                  <td colSpan={4} className="p-5" role="status">
                    {err ? "목록을 불러오지 못했습니다." : "불러오는 중입니다."}
                  </td>
                </tr>
              ) : people.members.length + people.invitations.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-5 text-label-neutral">
                    아직 선생님이 없습니다.
                  </td>
                </tr>
              ) : (
                <>
                  {people.members.map((m) => (
                    <tr key={m.user_id} className="border-b border-line last:border-0">
                      <td className="px-3 py-4 sm:px-5">
                        <span className="[overflow-wrap:anywhere]">{m.email}</span>
                        <span className="mt-1 block text-label-neutral sm:hidden">
                          {m.role === "admin" ? "담당자" : "선생님"} · {"소속"}
                        </span>
                      </td>
                      <td className="hidden px-1 py-4 sm:table-cell">{m.role === "admin" ? "담당자" : "선생님"}</td>
                      <td className="hidden px-1 py-4 text-label-neutral sm:table-cell">소속</td>
                      <td className="px-1 py-2">
                        <button
                          type="button"
                          disabled={busy || (m.role === "admin" && admins === 1)}
                          title={m.role === "admin" && admins === 1 ? "마지막 담당자" : undefined}
                          onClick={() => confirmRemoval({ kind: "member", id: m.user_id, email: m.email })}
                          className="min-h-11 px-1 font-semibold text-primary-readable underline underline-offset-4 disabled:cursor-not-allowed disabled:text-label-alternative disabled:no-underline"
                        >
                          내보내기
                        </button>
                      </td>
                    </tr>
                  ))}
                  {people.invitations.map((i) => (
                    <tr key={i.id} className="border-b border-line last:border-0">
                      <td className="px-3 py-4 sm:px-5">
                        <span className="[overflow-wrap:anywhere]">{i.email}</span>
                        <span className="mt-1 block text-label-neutral sm:hidden">
                          {i.role === "admin" ? "담당자" : "선생님"} · {new Date(i.expires_at).getTime() <= now ? "만료" : "초대 중"}
                        </span>
                      </td>
                      <td className="hidden px-1 py-4 sm:table-cell">{i.role === "admin" ? "담당자" : "선생님"}</td>
                      <td className="hidden px-1 py-4 text-label-neutral sm:table-cell">{new Date(i.expires_at).getTime() <= now ? "만료" : "초대 중"}</td>
                      <td className="px-1 py-2">
                        <div className="flex flex-wrap">
                          <button
                            disabled={busy}
                            onClick={() => void invite(i.email, i.role)}
                            className="min-h-11 px-1 font-semibold text-primary-readable underline underline-offset-4 disabled:text-label-alternative"
                          >
                            다시 보내기
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => confirmRemoval({ kind: "invitation", id: i.id, email: i.email })}
                            className="min-h-11 px-1 font-semibold text-primary-readable underline underline-offset-4"
                          >
                            취소
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </>
              )}
            </tbody>
          </table>
        </section>
        <aside className="min-w-0 rounded-xl border border-line bg-surface p-5">
          <h2 className="mb-6 text-base font-bold">선생님 초대</h2>
          <form onSubmit={submit} className="space-y-5">
            <label className="block text-sm font-semibold">
              이메일
              <input type="email" required autoComplete="email" disabled={busy} value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
            </label>
            <label className="block text-sm font-semibold">
              역할
              <select value={role} disabled={busy} onChange={(e) => setRole(e.target.value)} className={input}>
                <option value="teacher">선생님</option>
                <option value="admin">담당자</option>
              </select>
            </label>
            <button disabled={busy} aria-busy={busy} className={`${primary} w-full`}>
              초대
            </button>
          </form>
          {status && (
            <p role="status" className="mt-5 text-sm text-label-neutral">
              {status}
            </p>
          )}
          {link && (
            <div className="mt-5 border-t border-line pt-5">
              <p className="mb-3 text-sm text-label-neutral">메일이 가지 않았습니다. 이 링크를 직접 전해 주세요.</p>
              <label className="text-sm font-semibold">
                초대 링크
                <input readOnly value={link} onFocus={(e) => e.target.select()} className={`${input} text-sm`} />
              </label>
              <button type="button" className={`${secondary} mt-3 w-full`} onClick={copy}>
                복사
              </button>
            </div>
          )}
        </aside>
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="remove-title"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClose={() => setRemoval(null)}
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-surface p-5 text-label-normal backdrop:bg-inverse-bg/30"
      >
        <h2 id="remove-title" className="text-base font-bold [overflow-wrap:anywhere]">
          {removal?.kind === "member" ? `${removal.email} 선생님을 내보낼까요?` : `${removal?.email ?? ""} 초대를 취소할까요?`}
        </h2>
        {dialogError && (
          <div className="mt-4">
            <ErrorNote>{dialogError}</ErrorNote>
          </div>
        )}
        <div className="mt-8 flex justify-end gap-3">
          <button autoFocus type="button" disabled={busy} onClick={() => dialog.current?.close()} className={secondary}>
            취소
          </button>
          <button type="button" disabled={busy} aria-busy={busy} onClick={remove} className={primary}>
            확인
          </button>
        </div>
      </dialog>
    </>
  );
}
export default function MembersPage() {
  return (
    <InstitutionPage>
      {(i, me) =>
        me.operator || i.role === "admin" ? (
          <Members institution={i} />
        ) : (
          <>
            <PageTitle title="선생님 관리" />
            <ErrorNote>담당자만 볼 수 있습니다.</ErrorNote>
          </>
        )
      }
    </InstitutionPage>
  );
}
