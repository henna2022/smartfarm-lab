"use client";
type Port = {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  setSignals?(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  close(): Promise<void>;
};
type Serial = { requestPort(): Promise<Port> };
export type BoardReply = { v: number; id: string; ok: boolean; error?: string; deviceId?: string; firmware?: string; provisioned?: boolean; wifi?: string; cloud?: string; accepted?: boolean };
const serialAPI = () => (navigator as Navigator & { serial?: Serial }).serial;
export const supportsSerial = () => typeof navigator !== "undefined" && !!serialAPI() && window.isSecureContext;
export class KitSerial {
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private reading: Promise<void> | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private writing: Promise<void> | null = null;
  private closed = false;
  private pending = new Map<string, { resolve: (value: BoardReply) => void; reject: (reason: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private constructor(private port: Port) {}
  static async connect() {
    const api = serialAPI();
    if (!api || !window.isSecureContext) throw new Error("PC의 Chrome 또는 Edge에서 이 화면을 열어 주세요.");
    const port = await api.requestPort();
    await port.open({ baudRate: 115200 });
    // 포트를 열면 OS 가 DTR·RTS 를 올리고, 이 키트 보드는 그 상태에서 리셋에 붙잡힌다(firmware/README 「시리얼 판독 팁」).
    // DTR(IO0)을 먼저 내리고 RTS(EN)를 나중에 내려야 다운로드 모드가 아니라 평소 부팅으로 올라온다.
    try {
      await port.setSignals?.({ dataTerminalReady: false });
      await new Promise(resolve => setTimeout(resolve, 100));
      await port.setSignals?.({ requestToSend: false });
    } catch { /* 신호선을 못 바꾸는 포트는 그대로 둔다. 보드가 붙잡혀 있으면 아래 hello 가 응답 없음으로 알린다. */ }
    const connection = new KitSerial(port);
    connection.reading = connection.read();
    // Opening USB serial may reset ESP32; allow its boot messages to finish.
    await new Promise(resolve => setTimeout(resolve, 1800));
    return connection;
  }
  async request(op: "hello" | "wifi.set" | "status", fields: Record<string, string> = {}): Promise<BoardReply> {
    if (this.closed || !this.port.writable) throw new Error("USB 연결이 끊어졌어요. 다시 연결해 주세요.");
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("보드가 응답하지 않아요. 개인용 펌웨어와 USB 케이블을 확인해 주세요."));
      }, 6000);
      this.pending.set(id, { resolve, reject, timer });
      this.writing = this.write({ v: 1, id, op, ...fields }).catch(() => {
        clearTimeout(timer); this.pending.delete(id);
        reject(new Error("USB 전송에 실패했어요. 케이블을 확인해 주세요."));
      });
    });
  }
  private async write(message: object) {
    const writer = this.port.writable!.getWriter();
    this.writer = writer;
    try { await writer.write(new TextEncoder().encode(`${JSON.stringify(message)}\n`)); }
    finally { writer.releaseLock(); if (this.writer === writer) this.writer = null; }
  }
  private failAll() {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer); pending.reject(new Error("USB 연결이 끊어졌어요. 다시 연결해 주세요."));
    }
    this.pending.clear();
  }
  private async read() {
    if (!this.port.readable) return;
    this.reader = this.port.readable.getReader();
    const decoder = new TextDecoder(); let buffer = ""; let discarding = false;
    try {
      while (!this.closed) {
        const { done, value } = await this.reader.read(); if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
          if (discarding || line.length > 4096) { discarding = false; continue; }
          try {
            const reply = JSON.parse(line) as BoardReply;
            if (reply.v !== 1 || typeof reply.id !== "string" || typeof reply.ok !== "boolean") continue;
            const waiting = this.pending.get(reply.id); if (!waiting) continue;
            clearTimeout(waiting.timer); this.pending.delete(reply.id);
            if (!reply.ok) waiting.reject(new Error("보드에서 설정을 받지 못했어요. 입력 내용을 확인하고 다시 시도해 주세요."));
            else waiting.resolve(reply);
          } catch { /* ESP32 boot diagnostics are not protocol frames. */ }
        }
        if (buffer.length > 4096) { buffer = ""; discarding = true; }
      }
    } catch { /* The pending requests receive the safe disconnect error below. */ }
    finally { this.reader.releaseLock(); this.reader = null; this.failAll(); }
  }
  async close() {
    this.closed = true; this.failAll();
    try { await this.writer?.abort(); await this.writing; } catch { /* Already disconnected. */ }
    try { await this.reader?.cancel(); await this.reading; } catch { /* Already unplugged. */ }
    try { await this.port.close(); } catch { /* OS already closed the device. */ }
  }
}
export function validateWifi(ssid: string, password: string) {
  const size = (text: string) => new TextEncoder().encode(text).length;
  if (size(ssid) < 1 || size(ssid) > 32 || /[\x00-\x1f\x7f]/.test(ssid)) return "Wi-Fi 이름은 1~32바이트로 입력해 주세요.";
  if (/[\x00-\x1f\x7f]/.test(password) || !((size(password) >= 8 && size(password) <= 63) || /^[a-fA-F0-9]{64}$/.test(password))) return "Wi-Fi 비밀번호는 8~63바이트 또는 64자리 영문 숫자 암호키여야 해요.";
  return null;
}
