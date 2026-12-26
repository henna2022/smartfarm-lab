"use client";

// ━━━ /control 공통: /k 로 들어온 PC(신버전 모드)면 그날 방 토큰을 확인하고 진행을 보고한다(POST /api/v2/progress → T-02) ━━━
//   신버전 모드가 아니면 children 을 그대로 그린다(구버전 배포 동작 그대로).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { completedCount, safeGet, safeRemove, safeSet, useRoomState } from "@/lib/sim";
import { fetchStatus, flushPending, needs } from "@/lib/v2/assessment";
import { expireLab, getLabCode, labFetch, LAB_EVENT } from "@/lib/v2/labMode";
import { getRoomSession } from "@/lib/v2/roomSession";
import { getSensorTrial, type Trial } from "@/lib/v2/labReadings";
import { batchSettled, currentRun, helpStep, recordSeconds, rememberRun, takeBatch, type Step } from "@/lib/v2/process";

function subscribe(check: () => void) {
  const storage = (event: StorageEvent) => {
    // safeGet의 메모리 폴백도 다른 탭의 입장·퇴장과 맞춘다.
    if (event.key?.startsWith("sfl:")) {
      if (event.newValue === null) safeRemove(event.key);
      else safeSet(event.key, event.newValue);
    }
    check();
  };
  const timer = setInterval(check, 1000); // 자정 만료·기존 체험 모드 저장값 변경도 감지
  window.addEventListener(LAB_EVENT, check);
  window.addEventListener("focus", check);
  window.addEventListener("storage", storage);
  return () => {
    clearInterval(timer);
    window.removeEventListener(LAB_EVENT, check);
    window.removeEventListener("focus", check);
    window.removeEventListener("storage", storage);
  };
}

const atPath = (path: string) => {
  if (path.startsWith("/control/battle/tune")) return "tune";
  const step = path.split("/")[2];
  if (step === "transfer") return "ai";
  return ["weather", "sensor", "auto", "battle", "quiz"].includes(step) ? step : "hub";
};

function Progress({ room, token, trial }: { room: string; token: string; trial: Trial }) {
  const pathname = usePathname();
  const state = useRoomState(room);
  const [help, setHelpNow] = useState<Step | null>(null);
  useEffect(() => {
    const sync = () => setHelpNow(helpStep());
    sync();
    window.addEventListener("sfl-help", sync);
    return () => window.removeEventListener("sfl-help", sync);
  }, [token]);
  // 허브 completedCount와 동일하게 stations.*.active를 본다.
  const body = JSON.stringify({
    steps: {
      weather: !!state.stations.weather.active,
      ai: !!state.stations.transfer.active,
      sensor: !!state.stations.sensor.active,
      auto: !!state.stations.auto.active,
    },
    at: atPath(pathname),
    trial,
    help,
  });
  const sent = useRef({ body: "", token: "", at: 0 });
  useEffect(() => {
    const report = () => {
      if (sent.current.body === body && sent.current.token === token && Date.now() - sent.current.at < 60_000) return;
      sent.current = { body, token, at: Date.now() };
      // 과정 기록 묶음(lib/v2/process.ts)을 함께 싣는다. 서버가 받았다고 답해야 지운다
      const proc = takeBatch();
      const run = currentRun();
      const payload = proc || run ? JSON.stringify({ ...JSON.parse(body), ...(run ? { run } : {}), ...(proc ? { proc } : {}) }) : body;
      void labFetch("/api/progress", { method: "POST", body: payload, signal: AbortSignal.timeout(10_000) })
        .then(async (r) => {
          if (!r.ok) return;
          const res = (await r.json()) as { run?: number };
          rememberRun(res.run);
          if (proc) batchSettled(proc.batch);
        })
        .catch(() => {});
    };
    report();
    const timer = setInterval(report, 60_000);
    return () => clearInterval(timer);
  }, [body, token]);
  // 머문 시간: 이 STEP 화면이 앞에 보일 때만 센다(허브·대결 조율은 STEP 으로 치지 않음). 10초마다 지난 시각과의 차이를 더하되
  //   PC 가 잠들었다 깨는 경우를 막으려고 한 번에 60초까지만
  const at = atPath(pathname);
  useEffect(() => {
    if (at === "hub" || at === "tune") return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const sec = Math.round(Math.min(now - last, 60_000) / 1000);
      last = now;
      if (sec > 0 && document.visibilityState === "visible") recordSeconds(at as Step, sec);
    }, 10_000);
    return () => clearInterval(timer);
  }, [at]);
  return null;
}

/** R4 사전 문항 관문: 이 방이 이번 회차에 사전을 안 냈고 이 PC 에서 마친 STEP 이 없으면 허브 대신 /control/pre.
 *  토큰마다 한 번만 묻는다(5초 안에 답이 없으면 이 PC 기록으로). STEP 을 하나라도 마쳤으면 묻지 않는다.
 *  「데이터 초기화」로 마친 STEP 이 없어지면 한 번 더 묻는다 */
function PreGate({ room, token, children }: { room: string; token: string; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const started = completedCount(useRoomState(room)) > 0;
  const skip = started || pathname === "/control/pre" || pathname.startsWith("/control/quiz");
  const [checked, setChecked] = useState("");
  // 「데이터 초기화」로 마친 STEP 이 0이 되면 다시 묻는다. 선생님 초기화 뒤 같은 PC 에 앉은 다음 반 학생이
  //   초기화를 누르고 화면 안에서 STEP 으로 넘어가면 사전 문항 없이 수업이 시작됐다(이미 낸 반은 서버가 냈다고 답해 그대로 지나간다)
  const wasStarted = useRef(started);
  useEffect(() => {
    if (wasStarted.current && !started) setChecked("");
    wasStarted.current = started;
  }, [started]);
  useEffect(() => {
    void flushPending();
  }, [token]);
  // 묻지 않는 화면(앞 반이 두고 간 골든벨 등)에서는 물은 것으로 치지 않고, 허브로 나오면 그때 묻는다
  useEffect(() => {
    if (skip || checked === token) return;
    let active = true;
    void (async () => {
      await flushPending();
      const ask = needs("pre", await fetchStatus());
      if (!active) return; // 그새 STEP 을 마쳤거나 방이 바뀌었다
      if (ask) router.replace("/control/pre");
      setChecked(token);
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 토큰(그날 그 방)마다, 초기화 뒤에 한 번. 경로가 바뀔 때마다 다시 묻지 않는다
  }, [token, skip, checked]);
  return skip || checked === token ? <>{children}</> : null;
}

export default function ControlLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const snapshot = useCallback(() => {
    const code = getLabCode();
    if (!code) return "legacy";
    const session = getRoomSession(code);
    if (!session) return JSON.stringify({ code });
    const step = atPath(pathname);
    const chosen = step === "weather"
      ? safeGet(`dg_wxsim:${session.room}`) === "1"
      : (step === "sensor" || step === "auto") && safeGet(`dg_${step}mode:${session.room}`) === "virtual";
    // STEP 3·4 는 마지막 측정값 요청 결과(키트 응답 없음·인터넷)를 이유로 쓴다(lib/v2/labReadings)
    const trial: Trial = chosen ? "choice" : step === "sensor" || step === "auto" ? getSensorTrial() : null;
    return JSON.stringify({ code, ...session, trial });
  }, [pathname]);
  const value = useSyncExternalStore(subscribe, snapshot, () => "");
  const access = value && value !== "legacy"
    ? JSON.parse(value) as { code: string; room?: number; token?: string; trial?: Trial }
    : null;
  const code = access?.code;
  const token = access?.token;
  useEffect(() => {
    if (code && !token) {
      expireLab(code);
      router.replace(`/k/${encodeURIComponent(code)}`);
    }
  }, [code, token, router]);

  // 인증 확인 전에는 구버전 방 고르기나 STEP의 데이터 효과를 마운트하지 않는다.
  if (!value || (access && !access.token)) return null;
  return <>
    {access?.token && <Progress room={String(access.room)} token={access.token} trial={access.trial ?? null} />}
    {access?.token ? <PreGate room={String(access.room)} token={access.token}>{children}</PreGate> : children}
  </>;
}
