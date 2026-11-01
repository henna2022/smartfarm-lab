import { NextRequest } from "next/server";
import { guarded, json, precheck, student } from "../../../../lib/server/v2/http";

// 「내 AI 성능 검토하기」 제한 시간: 우리 기관 설정(institutions.tune_minutes). 읽지 못하면 5분(구버전과 같음)

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const bad = precheck(req, false);
  if (bad) return json({ minutes: 5, unavailable: true });
  const res = await guarded(async () => {
    const ctx = await student(req);
    return ctx instanceof Response ? ctx : json({ minutes: ctx.institution.tune_minutes });
  });
  return res.ok ? res : json({ minutes: 5, unavailable: true });
}
