// ━━━ 서버 전용 · 한 번만 보여 주는 비밀값(초대 링크 토큰, 키트 비밀 키) — DB 에는 SHA-256 해시만 ━━━
import { createHash, randomBytes } from "crypto";

/** 32바이트 무작위, base64url 43자 */
export const newSecret = () => randomBytes(32).toString("base64url");

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const SECRET_FORMAT = /^[A-Za-z0-9_-]{43}$/;
