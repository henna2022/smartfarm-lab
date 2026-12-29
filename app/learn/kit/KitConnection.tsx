"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, Cable, Check, KeyRound, LoaderCircle, Radio, ShieldCheck, Wifi } from "lucide-react";
import { KitSerial, supportsSerial, validateWifi } from "@/lib/personal/serial";
import { formatKitCode, KIT_CODE_PATTERN, kitIsOnline, normalizeKitCode, type KitSession } from "@/lib/personal/types";
import styles from "./connection.module.css";

export async function api(method = "GET", body?: object) {
  const response = await fetch("/api/personal/session", {
    method, cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(10000),
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "연결을 확인하지 못했어요. 다시 시도해 주세요.");
  return result;
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const subscribeBrowser = () => () => {};
const serverSerialSupport = () => null;
export function KitConnection() {
  const [session, setSession] = useState<KitSession | null>(null);
  const [code, setCode] = useState("");
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState(false);
  const [notice, setNotice] = useState("");
  const [usbReady, setUsbReady] = useState(false);
  const supported = useSyncExternalStore<boolean | null>(subscribeBrowser, supportsSerial, serverSerialSupport);
  const [now, setNow] = useState(() => Date.now());
  const serial = useRef<KitSerial | null>(null);
  const run = useRef(0);
  const mounted = useRef(false);
  const refreshSequence = useRef(0);
  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    const result: KitSession = await api();
    if (mounted.current && sequence === refreshSequence.current) { setSession(result); setPollError(false); setNow(Date.now()); }
    return result;
  }, []);
  useEffect(() => {
    mounted.current = true;
    void refresh().catch(() => { if (mounted.current) setPollError(true); });
    const timer = setInterval(() => {
      setNow(Date.now());
      void refresh().catch(() => { if (mounted.current) setPollError(true); });
    }, 5000);
    return () => {
      mounted.current = false;
      // 진행 중인 USB 작업과 키트 상태 조회를 모두 무효화한다.
      run.current += 1;
      refreshSequence.current += 1;
      clearInterval(timer);
      void serial.current?.close();
      serial.current = null;
    };
  }, [refresh]);
  const device = session?.device;
  const online = !!device && !pollError && kitIsOnline(device, now);
  const step = !device ? 0 : online && !usbReady ? 3 : usbReady ? 2 : 1;
  async function enterCode(event: React.FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    if (!KIT_CODE_PATTERN.test(normalizeKitCode(code))) { setError("키트 연결코드 8자리 전체를 입력해 주세요."); return; }
    setBusy("키트 확인 중");
    try { await api("POST", { code: normalizeKitCode(code) }); setCode(""); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "연결을 다시 시도해 주세요."); }
    finally { setBusy(""); }
  }
  async function connectUsb() {
    if (!device) return;
    const current = ++run.current;
    setBusy("USB 보드 확인 중"); setError(""); setNotice(""); setUsbReady(false);
    let connection: KitSerial | null = null;
    try {
      const previous = serial.current; serial.current = null; await previous?.close();
      if (current !== run.current) return;
      connection = await KitSerial.connect();
      if (current !== run.current) { await connection.close(); return; }
      serial.current = connection;
      const board = await connection.request("hello");
      if (board.firmware !== "personal-1" || !board.provisioned) throw new Error("개인용 펌웨어 설치가 필요한 보드예요. 키트 제공자에게 개인용 설치를 요청해 주세요.");
      if (board.deviceId !== device.id) throw new Error("입력한 코드와 다른 보드예요. 해당 키트의 USB와 연결코드를 확인해 주세요.");
      if (current === run.current) { setUsbReady(true); setNotice("내 키트가 맞아요. 사용할 Wi-Fi를 입력해 주세요."); }
    } catch (e) {
      await connection?.close();
      if (serial.current === connection) serial.current = null;
      if (current === run.current) setError(e instanceof DOMException && e.name === "NotFoundError" ? "USB 선택을 취소했어요. 준비되면 다시 연결해 주세요." : e instanceof Error ? e.message : "USB 연결을 다시 시도해 주세요.");
    } finally { if (current === run.current) setBusy(""); }
  }
  async function saveWifi(event: React.FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    const invalid = validateWifi(ssid, password);
    if (invalid) { setError(invalid); return; }
    const connection = serial.current; if (!connection) return;
    const current = ++run.current; const started = Date.now();
    setBusy("Wi-Fi 설정을 보드에 전달 중");
    try {
      const pending = connection.request("wifi.set", { ssid, password });
      setPassword(""); setShowPassword(false);
      await pending;
      if (current !== run.current) return;
      let wifiConnected = false;
      while (Date.now() - started < 90000 && current === run.current) {
        await wait(2000);
        if (current !== run.current) return;
        const status = await connection.request("status");
        if (current !== run.current) return;
        if (status.error === "wifi_storage_failed") throw new Error("Wi-Fi 정보를 보드에 저장하지 못했어요. 전원을 확인한 뒤 USB 설정을 다시 시도해 주세요.");
        if (status.wifi === "failed") throw new Error("Wi-Fi에 연결하지 못했어요. 2.4GHz 네트워크 이름과 비밀번호를 확인해 주세요.");
        wifiConnected = status.wifi === "connected";
        setBusy(wifiConnected ? "Wi-Fi 연결 완료 · 키트의 첫 신호를 기다리는 중" : "키트가 Wi-Fi에 연결하는 중");
        if (wifiConnected) {
          const result = await refresh();
          if (current !== run.current) return;
          if (result.device && kitIsOnline(result.device) && Date.parse(result.device.lastSeen!) >= started) {
            setUsbReady(false); setNotice("연결을 마쳤어요! 전원을 유지하면 USB 없이도 센서 값을 볼 수 있어요.");
            await connection.close(); if (serial.current === connection) serial.current = null; return;
          }
        }
      }
      if (current === run.current) throw new Error(wifiConnected ? "Wi-Fi에는 연결됐지만 서비스에서 키트 신호를 아직 받지 못했어요. 인터넷 연결과 개인용 펌웨어의 서비스 설정을 확인해 주세요." : "연결 시간이 오래 걸려요. USB와 Wi-Fi를 확인한 뒤 다시 시도해 주세요.");
    } catch (e) {
      if (current === run.current) setError(e instanceof Error ? e.message : "Wi-Fi 설정을 다시 시도해 주세요.");
    } finally { if (current === run.current) setBusy(""); }
  }
  async function cancelUsb() {
    ++run.current; setPassword(""); setShowPassword(false); setUsbReady(false); setBusy("");
    const connection = serial.current; serial.current = null; await connection?.close();
    setNotice("USB 설정을 닫았어요. 이미 보드에 전달한 Wi-Fi 설정은 보드에서 계속 진행될 수 있어요.");
  }
  async function disconnect() {
    setError(""); setBusy("연결 해제 중"); ++run.current;
    try {
      await api("DELETE"); await serial.current?.close(); serial.current = null;
      setUsbReady(false); setPassword(""); setSsid(""); setNotice(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "다시 시도해 주세요."); }
    finally { setBusy(""); }
  }
  return <section className={styles.panel} aria-labelledby="kit-connection-title">
    <div className={styles.top}><span className={styles.icon}><Cable size={25}/></span><div><span className="eyebrow">CONNECT YOUR FARM</span><h2 id="kit-connection-title">내 키트 연결하기</h2><p>이메일 없이, 키트 연결코드 하나로 시작해요.</p></div><span className={styles.badge}>ESP32 개인 키트</span></div>
    <ol className={styles.steps} aria-label="키트 연결 단계">{["연결코드", "USB 확인", "Wi-Fi 설정", "연결 완료"].map((label, i) => <li key={label} aria-current={i === step ? "step" : undefined} aria-disabled={i > step ? true : undefined} className={i < step ? styles.done : i === step ? styles.current : styles.upcoming}><span>{i < step ? <Check size={15}/> : i + 1}</span>{label}</li>)}</ol>
    <div className={styles.columns}><div>
      {!session && !pollError && <p role="status">키트 연결 상태를 확인하고 있어요.</p>}
      {session?.configured === false && <p className={styles.info} role="status">개인 키트 연결 서비스를 준비 중이에요. 키트 준비와 학습 미션은 지금도 이용할 수 있어요.</p>}
      {!device && <form onSubmit={enterCode} className={styles.form}>
        <label className="field-label" htmlFor="kit-code">키트 연결코드</label>
        <p id="kit-code-help" className={styles.hint}>키트에 동봉된 카드의 8자리 코드를 입력하세요. 학교용 방 번호와는 달라요.</p>
        <input id="kit-code" className="learn-input" type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={20} placeholder="XXXX-XXXX" value={code} onChange={e => setCode(formatKitCode(e.target.value))} aria-describedby="kit-code-help" disabled={!!busy}/>
        <button className="learn-primary" disabled={!!busy || !session?.configured} type="submit">내 키트 확인<ArrowRight size={17}/></button>
      </form>}
      {device && <>
        <div className={styles.device}><span className={styles.icon}><Radio size={24}/></span><div><h3>{device.name}</h3><p className={online ? styles.online : styles.offline}>{online ? "실제 키트 연결됨" : "키트 신호를 기다리고 있어요"}</p><small>기기 식별번호 · {device.id.slice(0, 8)}</small></div></div>
        {online && device.telemetry && <dl className={styles.sensors}>{([["온도", device.telemetry.temperature, "°C"], ["공기 습도", device.telemetry.humidity, "%RH"], ["흙 수분 상대값", device.telemetry.soil, "%"], ["밝기 상대값", device.telemetry.light, "%"]] as const).map(([label, value, unit]) => <div key={label}><dt>{label}</dt><dd>{value === null ? "측정 대기" : `${Math.round(value * 10) / 10}${unit}`}</dd></div>)}</dl>}
        {online && <p className={styles.hint}>보드가 보낸 최근 20초 이내 실제 측정값이에요. 흙 수분과 밝기는 센서 보정 기준의 상대값이에요.</p>}
        {!usbReady && <div className={styles.usb}><h3>{online ? "Wi-Fi를 바꾸고 싶나요?" : "USB로 처음 한 번 연결해 주세요"}</h3><p>데이터 전송이 가능한 USB 케이블로 PC와 키트를 연결하세요. 보드 선택창에서 내 ESP32를 선택해 주세요.</p><button type="button" className="learn-primary" disabled={!!busy || !supported} onClick={connectUsb}><Cable size={17}/>USB로 Wi-Fi 설정</button></div>}
        {usbReady && <form onSubmit={saveWifi} className={styles.form}>
          <h3><Wifi size={19}/>키트가 사용할 Wi-Fi</h3><p className={styles.hint}>2.4GHz 가정용 Wi-Fi를 사용하세요. 웹 로그인 화면이 뜨는 공공 Wi-Fi는 지원하지 않아요.</p>
          <label htmlFor="kit-ssid" className="field-label">Wi-Fi 이름</label><input className="learn-input" id="kit-ssid" autoComplete="off" value={ssid} onChange={e => setSsid(e.target.value)} disabled={!!busy} required/>
          <label htmlFor="kit-wifi-password" className="field-label">Wi-Fi 비밀번호</label><div className={styles.password}><input className="learn-input" id="kit-wifi-password" type={showPassword ? "text" : "password"} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} disabled={!!busy} required/><button type="button" aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)} disabled={!!busy}>{showPassword ? "숨기기" : "보기"}</button></div>
          <p className={styles.hint}><ShieldCheck size={15}/>비밀번호는 USB로 보드에만 전달해요.</p><button type="submit" disabled={!!busy} className="learn-primary">Wi-Fi 저장하고 연결<ArrowRight size={17}/></button>
        </form>}
        {(usbReady || busy.includes("USB")) && <button className={styles.textButton} type="button" onClick={cancelUsb}>USB 설정 닫기</button>}
        <button type="button" className={styles.textButton} disabled={!!busy} onClick={disconnect}>이 브라우저에서 연결 해제</button>
      </>}
      {supported === false && <p className={styles.info}>USB 설정은 PC의 Chrome 또는 Edge에서 이용해 주세요. Wi-Fi 설정을 마친 키트는 다른 브라우저에서도 연결코드로 확인할 수 있어요.</p>}
      {pollError && <p role="alert" className={styles.error}>키트 상태를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.<button type="button" className={styles.textButton} onClick={() => { void refresh().catch(() => setPollError(true)); }}>다시 확인</button></p>}
      {busy && <p role="status" className={styles.progress}><LoaderCircle size={17}/>{busy}</p>}
      {notice && <p role="status" className={styles.info}>{notice}</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </div><aside className={styles.guide}><KeyRound size={25}/><h3>연결코드는<br/>우리 농장의 열쇠예요</h3><p>이 코드를 아는 사람이 키트에 접근할 수 있어요. 동봉된 카드를 보관하고 다른 사람에게 공유하지 마세요.</p><ul><li>처음에는 USB로 Wi-Fi 설정</li><li>다음부터는 코드로 바로 연결</li><li>이 브라우저에서 30일간 연결 유지</li></ul><details><summary>코드가 없거나 보드를 교체했나요?</summary><p>키트 제공자에게 연결코드 재발급을 요청하세요. 코드 재발급 시 이전 코드와 브라우저 연결을 함께 해제해야 해요.</p></details><details><summary>USB 연결이 안 되나요?</summary><p>충전 전용 케이블 대신 데이터 케이블을 사용하고, 다른 시리얼 프로그램을 닫아 주세요. 학교용 펌웨어가 설치된 키트는 개인용 펌웨어를 먼저 설치해야 해요.</p></details></aside></div>
  </section>;
}
