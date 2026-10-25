// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 외부 API(업스트림) 호출 공통 유틸
// 타임아웃 + 1회 재시도 + 실패 시 상태코드 포함 에러
// (메인 앱 doctor_green/lib/upstream.ts 이식)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export class UpstreamError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "UpstreamError";
    this.status = status;
  }
}

interface FetchUpstreamOptions extends RequestInit {
  timeoutMs?: number;
  retries?: number;
}

// 업스트림(외부 API) fetch: AbortController 타임아웃 적용, !res.ok면 상태코드 포함 에러,
// 멱등 GET 요청 전제로 실패 시 1회 재시도.
export async function fetchUpstream(
  url: string,
  options: FetchUpstreamOptions = {}
): Promise<Response> {
  const { timeoutMs = 8000, retries = 1, ...init } = options;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      throw new UpstreamError(`Upstream fetch failed: ${res.status}`, res.status);
    }
    return res;
  } catch (e) {
    // 재시도는 **응답을 못 받은 경우**(네트워크 끊김·타임아웃)에만 한다.
    //   상류가 상태코드로 답한 것은 다시 물어도 같은 답이 오기 쉽고, 429 는 재시도가
    //   상황을 악화시키며, 5xx·4xx 는 그 구간에서 상류 호출을 두 배로 만든다.
    //   기상청은 운영자 계정의 일일 쿼터를 쓰므로 헛호출 하나가 다음 수업 몫을 깎는다.
    if (retries > 0 && !(e instanceof UpstreamError)) {
      return fetchUpstream(url, { ...options, retries: retries - 1 });
    }
    if (e instanceof UpstreamError) throw e;
    const msg = e instanceof Error ? e.message : String(e);
    throw new UpstreamError(`Upstream fetch error: ${msg}`, 502);
  } finally {
    clearTimeout(timer);
  }
}
