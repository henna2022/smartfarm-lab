#!/usr/bin/env node
// Manufacture one personal kit. Never prints codes/tokens; files are private by default.
import { randomBytes, randomInt, randomUUID, createHash, X509Certificate } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import nextEnv from "@next/env";
nextEnv.loadEnvConfig(process.cwd());
const args = process.argv.slice(2);
const option = name => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };
if (args.includes("--help")) {
  console.log("node scripts/personal/create-kit.mjs --origin https://PERSONAL-APP --ca /path/root-ca.pem [--name 농장이름] [--register]\nDefault: create private factory files and registration SQL only. --register inserts into the separate PERSONAL Supabase project after migration.");
  process.exit(0);
}
const hash = text => createHash("sha256").update(text).digest("hex");
const quote = text => `'${text.replaceAll("'", "''")}'`;
try {
  const origin = new URL(option("--origin") || "");
  if (origin.protocol !== "https:" || origin.href !== `${origin.origin}/` || origin.hostname.endsWith(".example.com") || origin.hostname === "localhost" || origin.username || origin.password) throw new Error("Use the real HTTPS personal app origin, with no path/query.");
  const caPath = option("--ca");
  if (!caPath) throw new Error("--ca must point to the trusted root CA PEM for the personal app origin.");
  const ca = await readFile(caPath, "utf8");
  const cert = new X509Certificate(ca);
  if (!cert.ca || ca.includes(')PEM"')) throw new Error("A valid trusted root CA PEM is required.");
  const name = option("--name") || "나의 스마트팜";
  if (name.length > 40 || !name.trim()) throw new Error("Kit name must be 1–40 characters.");
  const id = randomUUID(); const token = randomBytes(32).toString("hex");
  // 8자리, 0·O·1·I·L 제외 31글자(lib/personal/types.ts KIT_CODE_PATTERN). 카드에는 4-4로 적는다.
  const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  const code = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join("");
  const displayed = `${code.slice(0, 4)}-${code.slice(4)}`;
  const row = { id, name, code_hash: hash(code), token_hash: hash(token) };
  const directory = resolve("personal/secrets", id);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const save = (file, contents) => writeFile(resolve(directory, file), contents, { mode: 0o600, flag: "wx" });
  await save("config_personal.h", `#pragma once\n#define DEVICE_ID ${JSON.stringify(id)}\n#define DEVICE_TOKEN ${JSON.stringify(token)}\n#define PERSONAL_API_ORIGIN ${JSON.stringify(origin.origin)}\nstatic const char ROOT_CA_PEM[] = R"PEM(${ca.trim()}\n)PEM";\n`);
  await save("kit-card.txt", `SMARTFARM LAB · 개인 키트\n${name}\n\n키트 연결코드: ${displayed}\n\n이 코드는 키트의 열쇠입니다. 보관하고 공유하지 마세요.\n기기 식별번호: ${id}\n연결 화면: ${origin.origin}/learn/kit\n`);
  await save("registration.sql", `-- Run ONLY in the personal Supabase project. Contains hashes, never the printed connection code.\ninsert into public.personal_devices (id,name,code_hash,token_hash) values (${quote(id)},${quote(name)},${quote(row.code_hash)},${quote(row.token_hash)});\n`);
  if (args.includes("--register")) {
    const url = process.env.PERSONAL_SUPABASE_URL?.replace(/\/$/, "");
    const key = process.env.PERSONAL_SUPABASE_SERVICE_KEY;
    if (!url || !key) throw new Error(`Factory files saved in ${directory}; personal Supabase variables are missing. Registration NOT performed.`);
    const parsed = new URL(url);
    const school = process.env.NEXT_PUBLIC_EDU_SUPABASE_URL;
    if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".supabase.co") || parsed.pathname !== "/" || parsed.search || parsed.hash || parsed.username || parsed.password || (school && parsed.hostname === new URL(school).hostname)) throw new Error("Refusing non-personal database configuration. Factory files are saved; registration NOT performed.");
    const response = await fetch(`${url}/rest/v1/personal_devices`, { method: "POST", headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}), "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(row), signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`Factory files saved in ${directory}; registration not confirmed (HTTP ${response.status}). Check device ID before retrying saved SQL.`);
    console.log(`Registered personal device ${id}. Private files: ${directory}`);
  } else console.log(`Factory files prepared: ${directory}\nNot registered yet. Apply registration.sql only in the new personal project.`);
} catch (error) { console.error(error instanceof Error ? error.message : "Factory setup failed."); process.exitCode = 1; }
