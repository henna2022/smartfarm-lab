"use client";

// ━━━ STEP 4 — 카메라(영상) 연결 (PC 레이아웃) ━━━
import { useState } from "react";
import {
  useRoom,
  useRoomState,
  insertCameraFrame,
  setCameraSummary,
  activateStation,
  deactivateStation,
} from "@/lib/sim";
import {
  LabShell,
  LabColumns,
  RoomBadge,
  ProgressBadge,
  StationTitle,
  ConceptCard,
  StepTitle,
  CodeView,
  SupabasePanel,
  DoneBanner,
  fmtTime,
  Term,
} from "../shared";
import {
  Camera,
  CheckCircle2,
  Sprout,
  Calendar,
  MessageSquareText,
  Leaf,
  Flower2,
  type LucideIcon,
  RadioTower,
  Link2,
  Smartphone,
} from "lucide-react";

const SCENES = ["딸기 잎 감지", "딸기 꽃 감지", "열매 감지", "포기 전체"];

// note(SCENES) 종류별 아이콘/색 — 타임라인 배지 구분용
type NoteMeta = { Icon: LucideIcon; badge: string };
function noteMeta(note: string): NoteMeta {
  if (note.includes("잎")) return { Icon: Leaf, badge: "bg-g5 border-g4 text-g1" };
  if (note.includes("꽃")) return { Icon: Flower2, badge: "bg-[#fdf2f8] border-[#f9c9dd] text-[#be1a5f]" };
  if (note.includes("열매")) return { Icon: Sprout, badge: "bg-[#fef2f2] border-[#f7c9c9] text-[#c23a3a]" };
  return { Icon: Sprout, badge: "bg-[#f6f5ef] border-brd text-txt2" }; // 포기 전체 등
}

type Phase = "idle" | "connecting" | "ready" | "live";

export default function CameraStationPage() {
  const [room] = useRoom();
  const state = useRoomState(room);
  const active = state.stations.camera.active;

  const [phase, setPhase] = useState<Phase>(active ? "live" : "idle");
  const [camUrl, setCamUrl] = useState<string | null>(active ? "https://cam.doctorgreen.app/live" : null);

  const connect = () => {
    setPhase("connecting");
    setTimeout(() => {
      setCamUrl("https://cam.doctorgreen.app/live");
      setPhase("ready");
    }, 1000);
  };

  const capture = () => {
    const n = state.camera_frames.length + 1;
    const scene = SCENES[Math.floor(Math.random() * SCENES.length)];
    insertCameraFrame(room, {
      file: `frame_${String(n).padStart(4, "0")}.jpg`,
      note: scene,
    });
  };

  const goLive = () => {
    setPhase("live");
    capture();
    activateStation(room, "camera", { url: camUrl });
  };

  const urlMasked = camUrl ? camUrl.replace("https://", "") : null;

  return (
    <LabShell
      backHref="/control"
      right={<RoomBadge room={room} />}
      progress={<ProgressBadge room={room} stations={state.stations} />}
    >
      <StationTitle
        step={4}
        emoji={<Camera className="w-8 h-8 text-g1" />}
        title="카메라(영상) 연결"
        sub="작물을 실시간으로 보는 카메라를 앱에 연결해요"
        active={active}
      />

      <LabColumns
        left={
          <>
            <ConceptCard emoji={<RadioTower className="w-5 h-5 text-g1" />} title="카메라는 어떻게 핸드폰에 보여요?">
              USB 웹캠은 <b>혼자선 인터넷에 못 올라가요</b>(WiFi·두뇌가 없음). 그래서{" "}
              <b>WiFi 카메라(ESP32-CAM)</b>가 사진을 <b>클라우드(Supabase)</b>에 올리고,
              앱은 그 주소(
              <code className="bg-bg-main px-1 rounded">
                <Term
                  word="camera_url"
                  desc="카메라가 찍은 영상을 어디서 볼 수 있는지 알려주는 인터넷 주소예요."
                />
              </code>
              )로 영상을 보여줘요.
            </ConceptCard>

            {/* ① 카메라 연결 */}
            <div className="bg-bg-card border border-brd rounded-2xl p-5">
              <StepTitle n={1}>카메라 연결하기 (가상)</StepTitle>
              <p className="text-sm text-txt2 mb-3">
                실제로는 카메라를 WiFi에 연결하지만, 여기선 버튼 한 번으로 연결돼요.
              </p>
              {phase === "idle" ? (
                <button
                  onClick={connect}
                  className="bg-g1 text-white font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  카메라 연결하기
                </button>
              ) : phase === "connecting" ? (
                <div className="inline-block bg-bg-main border border-brd text-txt3 font-bold text-sm px-5 py-2.5 rounded-xl">
                  카메라 찾는 중…
                </div>
              ) : (
                <div className="bg-g5 border border-g4 rounded-xl p-3.5 flex items-center gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-g1 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] text-txt3">연결된 카메라 주소</p>
                    <p className="text-[13px] font-mono font-bold text-g1 truncate">{urlMasked}</p>
                  </div>
                </div>
              )}
            </div>

            {/* ② 코드에 주소 자동 끼우기 */}
            <div className="bg-bg-card border border-brd rounded-2xl p-5">
              <StepTitle n={2}>이 주소가 실제 코드에 들어가요</StepTitle>
              <p className="text-sm text-txt2 mb-3">
                연결되면 <b>camera_url 자리</b>에 자동으로 채워져, 앱이 그 영상을 띄워요.
              </p>
              <CodeView
                parts={[
                  "// 실시간 화면 (실제 앱 코드)\n",
                  "<img src={device.camera_url} />\n",
                  "// camera_url = ",
                  { slot: "카메라 주소", value: phase === "idle" || phase === "connecting" ? null : urlMasked },
                ]}
              />
            </div>

            {/* ③ 라이브 시작 */}
            <div className="bg-bg-card border border-brd rounded-2xl p-5">
              <StepTitle n={3}>라이브 켜기 · 스냅샷 찍기</StepTitle>
              <p className="text-sm text-txt2 mb-3">
                라이브를 켜면 카메라가{" "}
                <Term
                  word="스냅샷"
                  desc="카메라가 지금 이 순간을 찍은 사진 한 장이에요."
                />
                (프레임)을 클라우드로 보내요. 보낼 때마다 가상 DB에 쌓여요.
              </p>
              {!active ? (
                <button
                  onClick={goLive}
                  disabled={phase === "idle" || phase === "connecting"}
                  className="bg-g3 text-g1 font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition disabled:opacity-40 inline-flex items-center gap-1.5"
                >
                  {phase === "idle" || phase === "connecting" ? (
                    "먼저 카메라를 연결해 주세요"
                  ) : (
                    <>
                      <span className="w-2 h-2 rounded-full bg-red-500 inline-block shrink-0" />
                      라이브 켜기
                    </>
                  )}
                </button>
              ) : (
                <button
                  onClick={capture}
                  className="bg-g3 text-g1 font-extrabold text-sm px-5 py-2.5 rounded-xl active:scale-[0.98] transition inline-flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  스냅샷 한 장 더 찍기
                </button>
              )}
            </div>
          </>
        }
        right={
          <>
            {/* 가상 라이브 미리보기 */}
            <div className="rounded-2xl overflow-hidden border border-brd bg-[#10241c] aspect-video relative flex items-center justify-center">
              {active ? (
                <>
                  <Sprout className="w-12 h-12 text-g3" style={{ animation: "simPulse 2s infinite" }} />
                  <div className="absolute top-2 left-2 flex items-center gap-1 bg-black/60 text-white text-[11px] font-bold px-2 py-1 rounded-md">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block" style={{ animation: "simPulse 1.2s infinite" }} />
                    LIVE
                  </div>
                  <div className="absolute bottom-2 right-2 text-white/70 text-[10px] font-mono">
                    {state.camera_frames.length} frames
                  </div>
                </>
              ) : (
                <div className="text-center text-white/40">
                  <Camera className="w-8 h-8 mb-1 mx-auto block" />
                  <p className="text-xs">아직 카메라가 연결되지 않았어요</p>
                </div>
              )}
            </div>

            <SupabasePanel
              table="camera_frames"
              columns={[
                { key: "id", label: "id" },
                { key: "file", label: "file" },
                { key: "note", label: "note" },
                { key: "created_at", label: "created_at" },
              ]}
              rows={state.camera_frames}
              emptyHint="아직 영상이 없어요. ③에서 '라이브 켜기'를 눌러보세요."
              format={(k, v) => (k === "created_at" ? fmtTime(v) : String(v ?? "—"))}
            />

            {/* 🗓 감지 로그 타임라인 (라이브 active일 때) */}
            {active && (
              <div className="bg-bg-card border border-brd rounded-2xl p-5">
                <div className="flex items-center gap-2 mb-1">
                  <Calendar className="w-5 h-5 shrink-0" />
                  <h3 className="text-sm font-extrabold">감지 로그 타임라인</h3>
                </div>
                <p className="text-xs text-txt3 mb-4">
                  카메라가 시간마다 무엇을 봤는지 위에서 아래로 쌓여요.{" "}
                  <b className="text-g1">스냅샷을 몇 장 더 찍어 기록을 쌓아보세요.</b>
                </p>

                {state.camera_frames.length === 0 ? (
                  <p className="text-sm text-txt3 text-center py-6">
                    아직 감지 기록이 없어요. 왼쪽 ③에서 스냅샷을 찍어보세요.
                  </p>
                ) : (
                  <ol className="relative ml-2 border-l-2 border-g4 space-y-4">
                    {[...state.camera_frames]
                      .slice()
                      .reverse()
                      .map((f, idx) => {
                        const meta = noteMeta(f.note);
                        const Icon = meta.Icon;
                        const latest = idx === 0; // 가장 최근 항목 강조
                        return (
                          <li key={f.id} className="relative pl-5">
                            <span
                              className={`absolute -left-[9px] top-1.5 w-4 h-4 rounded-full ${
                                latest ? "bg-g1 ring-2 ring-g4" : "bg-g4"
                              }`}
                            />
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`font-mono ${
                                  latest ? "text-g1 font-bold text-[13px]" : "text-txt3 text-[12px]"
                                }`}
                              >
                                {fmtTime(f.created_at)}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${meta.badge}`}
                              >
                                <Icon className="w-3 h-3 shrink-0" />
                                {f.note}
                              </span>
                              {latest && (
                                <span className="text-[10px] font-bold text-g1">← 방금</span>
                              )}
                            </div>
                          </li>
                        );
                      })}
                  </ol>
                )}
              </div>
            )}

            {/* ✍️ 오늘 농장 요약 (전원 심화) */}
            {active && (
              <div className="bg-g5 border border-g4 rounded-2xl p-5">
                <div className="flex items-center gap-2 mb-1.5">
                  <MessageSquareText className="w-5 h-5 text-g1 shrink-0" />
                  <h3 className="text-sm font-extrabold text-g1">오늘 농장 요약</h3>
                </div>
                <p className="text-sm text-txt2 leading-relaxed mb-3">
                  이 감지 기록을 보고, <b>오늘 딸기 농장에 무슨 일이 있었는지 한 문장으로</b>{" "}
                  정리해보세요.
                </p>
                <textarea
                  value={state.camera_summary}
                  onChange={(e) => setCameraSummary(room, e.target.value)}
                  rows={3}
                  placeholder="오늘 우리 농장은 ______ 했다."
                  className="w-full resize-none rounded-xl border border-brd bg-bg-card px-3.5 py-2.5 text-sm text-txt placeholder:text-txt3 focus:outline-none focus:border-g3"
                />
                {state.camera_summary.trim().length > 0 && (
                  <p className="mt-2 text-xs font-bold text-g1 inline-flex items-center gap-1" style={{ animation: "fadeIn 0.3s" }}>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    요약 저장됨
                  </p>
                )}
              </div>
            )}

            {/* 🔗 개념 연결 — STEP2 AI 비전 + 카메라 = 자동 병해 감시 (캡스톤 예습) */}
            <ConceptCard emoji={<Link2 className="w-5 h-5 text-g1" />} title="카메라 + AI 비전 = 자동 감시">
              STEP2에서 배운 <b>AI 비전</b>이 이 카메라 영상과 만나면, 사람이 계속 안 봐도{" "}
              <b>자동으로 병해를 감시</b>할 수 있어요. 다음 캡스톤에서 직접 이어 붙여볼 거예요.
            </ConceptCard>

            {active && (
              <>
                <DoneBanner href="/control/app" cta={<span className="inline-flex items-center gap-1.5"><Smartphone className="w-4 h-4" />내 앱에서 확인</span>}>
                  실시간 화면의 카메라가 켜졌어요!
                </DoneBanner>
                <button
                  onClick={() => deactivateStation(room, "camera")}
                  className="text-xs font-bold text-txt3 border border-brd rounded-xl px-4 py-2"
                >
                  연결 해제
                </button>
              </>
            )}
          </>
        }
      />
    </LabShell>
  );
}
