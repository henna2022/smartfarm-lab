// ━━━ 전시 화면(/video): 소개 영상 시각에 맞춰 키트로 보낼 명령 고르기 ━━━
//   ▸ 명령 목록(public/expo/cues.json)은 영상을 합칠 때 같이 나온다. t 는 영상 시각(초), patch 는 /api/device 에 보내는 값.
//   ▸ 키트는 명령을 몇 초 뒤에 따른다(확인 주기 3초 + 보드 처리). 그래서 lead 초만큼 미리 보낸다.
//   ▸ 영상이 건너뛰거나(찾기) 처음으로 돌아가면 명령을 하나씩 다시 쏘지 않고, 그 시각까지의 상태를 한 번에 맞춘다.
//     펌프(pump)는 상태가 아니라 한 번 도는 동작이라 건너뛴 구간의 것은 보내지 않는다.

export type KitPatch = Partial<{
  led_on: boolean;
  fan_on: boolean;
  pump_on: boolean;
  window_open: boolean;
  lcd_name: string | null;
  auto_on: boolean;
  light_th: number;
  hum_th: number;
  soil_th: number;
}>;

export interface Cue {
  t: number;
  label: string;
  patch: KitPatch;
  /** 물이 나가는 명령. 전시 화면에서 「펌프 포함」을 켰을 때만 보낸다 */
  pump?: boolean;
}

export interface CueStep {
  send: { label: string; patch: KitPatch }[];
  sent: ReadonlySet<number>;
}

const JUMP_BACK = 0.5; // 이보다 뒤로 갔으면 처음으로 돌아갔거나 되감은 것
const JUMP_AHEAD = 2.5; // timeupdate 간격(보통 0.25초, 가려진 탭 1초)보다 크게 뛰었으면 찾기

const merge = (cues: Cue[], idx: number[]): KitPatch => Object.assign({}, ...idx.map((i) => cues[i].patch));

/** 이전 시각 prev 에서 time 으로 왔을 때 보낼 명령과, 보낸 것으로 칠 목록. prev 가 null 이면 지금 시각의 상태부터 맞춘다 */
export function stepCues(cues: Cue[], sent: ReadonlySet<number>, prev: number | null, time: number, lead: number, withPump: boolean): CueStep {
  const due = cues.map((_, i) => i).filter((i) => cues[i].t - lead <= time);
  if (prev === null || time < prev - JUMP_BACK || time > prev + JUMP_AHEAD) {
    const state = due.filter((i) => !cues[i].pump);
    return { sent: new Set(due), send: state.length ? [{ label: "영상 위치에 맞춤", patch: merge(cues, state) }] : [] };
  }
  const fresh = due.filter((i) => !sent.has(i));
  if (!fresh.length) return { sent, send: [] };
  const plain = fresh.filter((i) => !cues[i].pump);
  const send = plain.length ? [{ label: plain.map((i) => cues[i].label).join(" · "), patch: merge(cues, plain) }] : [];
  if (withPump) for (const i of fresh) if (cues[i].pump) send.push({ label: cues[i].label, patch: cues[i].patch });
  return { sent: new Set([...sent, ...fresh]), send };
}
