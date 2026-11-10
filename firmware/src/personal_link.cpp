#ifdef PERSONAL_LINK
#include "personal_link.h"
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <time.h>
#include <atomic>
#include <mbedtls/x509_crt.h>
#include "config_personal.h"

namespace {
enum class WifiTrial : uint8_t { IDLE, REQUESTED, CONNECTING };
enum class Cloud : uint8_t { WAITING, ONLINE, ERROR };
enum class Error : uint8_t { NONE, WIFI_CONNECTION_FAILED, WIFI_STORAGE_FAILED, CLOUD_UNAVAILABLE };
std::atomic<WifiTrial> trial{WifiTrial::IDLE};
std::atomic<Cloud> cloud{Cloud::WAITING};
std::atomic<Error> safeError{Error::NONE};
std::atomic<bool> failed{false}, wifiConfigured{false}, wifiConnected{false};
std::atomic<bool> factoryReady{false};  // USB 작업 시작 전에 확정하고 이후에는 읽기만 한다
Preferences prefs;
// IDLE 에서는 USB 작업만 쓰고, REQUESTED 이후에는 loop 만 읽고 지운다.
// atomic 상태 전환으로 버퍼의 소유권도 함께 넘긴다. 공유 String 은 두지 않는다.
char pendingSsid[33] = {}, pendingPassword[65] = {};
uint32_t connectStarted = 0, lastSend = 0;

// 개인 펌웨어와 같은 공장 설정·UTF-8 검증 규칙
bool uuid(const String &s) {
  if (s.length() != 36) return false;
  for (unsigned i=0;i<36;i++) {
    if (i==8 || i==13 || i==18 || i==23) { if(s[i]!='-') return false; }
    else if (!isxdigit((unsigned char)s[i])) return false;
  }
  return true;
}
bool factoryConfigValid() {
  String id=DEVICE_ID, token=DEVICE_TOKEN, origin=PERSONAL_API_ORIGIN;
  if(!uuid(id) || id=="00000000-0000-4000-8000-000000000000" || id=="00000000-0000-0000-0000-000000000000") return false;
  if(token.length()!=64) return false;
  bool same=true;
  for(unsigned i=0;i<64;i++) {
    if(!isxdigit((unsigned char)token[i])) return false;
    if(token[i]!=token[0]) same=false;
  }
  if(same || !origin.startsWith("https://") || origin.endsWith("/")) return false;
  String host=origin.substring(8);host.toLowerCase();
  if(host.indexOf('.')<1 || host.indexOf("example")>=0 || host.indexOf("localhost")>=0) return false;
  for(unsigned i=0;i<host.length();i++)
    if(!isalnum((unsigned char)host[i]) && host[i]!='.' && host[i]!='-' && host[i]!=':') return false;
  mbedtls_x509_crt ca;mbedtls_x509_crt_init(&ca);
  int result=mbedtls_x509_crt_parse(&ca,(const unsigned char*)ROOT_CA_PEM,strlen(ROOT_CA_PEM)+1);
  bool valid=result==0 && ca.ca_istrue;
  mbedtls_x509_crt_free(&ca);return valid;
}
bool utf8(const String &s) {
  const uint8_t *p=(const uint8_t*)s.c_str(); size_t n=s.length();
  for(size_t i=0;i<n;) {
    uint8_t c=p[i++]; if(c<0x80) { if(c==0) return false; continue; }
    unsigned k; uint32_t cp;
    if(c>=0xc2 && c<=0xdf) {k=1;cp=c&31;}
    else if(c>=0xe0 && c<=0xef) {k=2;cp=c&15;}
    else if(c>=0xf0 && c<=0xf4) {k=3;cp=c&7;}
    else return false;
    if(i+k>n) return false;
    unsigned count=k;
    while(k--) {c=p[i++];if((c&0xc0)!=0x80)return false;cp=(cp<<6)|(c&63);}
    if((count==1 && cp<128)||(count==2 && cp<2048)||(count==3 && cp<65536)||cp>0x10ffff||(cp>=0xd800 && cp<=0xdfff))return false;
  }
  return true;
}

const char *wifiState() {
  if (trial.load() != WifiTrial::IDLE) return "connecting";
  if (failed.load()) return "failed";
  return wifiConnected.load() ? "connected" : "disconnected";
}
const char *cloudState() {
  if (trial.load() != WifiTrial::IDLE) return "waiting";
  switch (cloud.load()) {
    case Cloud::ONLINE: return "online";
    case Cloud::ERROR: return "error";
    default: return "waiting";
  }
}
const char *errorState() {
  if (trial.load() != WifiTrial::IDLE) return "";
  switch (safeError.load()) {
    case Error::WIFI_CONNECTION_FAILED: return "wifi_connection_failed";
    case Error::WIFI_STORAGE_FAILED: return "wifi_storage_failed";
    case Error::CLOUD_UNAVAILABLE: return "cloud_unavailable";
    default: return "";
  }
}
void reply(JsonDocument &out) {
  String body;
  serializeJson(out, body);
  // Wi-Fi 대기의 점 로그 뒤에도 웹이 JSON 을 읽도록 줄바꿈으로 시작하는 한 번의 쓰기로 보낸다.
  Serial.print("\n" + body + "\n");
}
void command(const String &line) {
  JsonDocument in, out;
  out["v"] = 1;
  out["id"] = nullptr;
  if (deserializeJson(in, line)) {
    out["ok"] = false; out["error"] = "invalid_json"; reply(out); return;
  }
  if (in["id"].is<String>() && uuid(in["id"].as<String>())) out["id"] = in["id"];
  if (!in["v"].is<int>() || in["v"].as<int>() != 1 || out["id"].isNull() || !in["op"].is<String>()) {
    out["ok"] = false; out["error"] = "invalid_request"; reply(out); return;
  }
  String op = in["op"].as<String>();
  out["ok"] = true;
  if (op == "hello") {
    out["deviceId"] = DEVICE_ID; out["firmware"] = "personal-1";
    out["wifi"] = wifiConnected.load() ? "connected" : "disconnected";
    out["provisioned"] = factoryReady.load();
    out["wifiConfigured"] = wifiConfigured.load();
  } else if (op == "status") {
    out["wifi"] = wifiState(); out["cloud"] = cloudState();
    const char *error = errorState();
    if (*error) out["error"] = error;
  } else if (op == "wifi.set") {
    String s = in["ssid"].as<String>(), p = in["password"].as<String>();
    bool hex = p.length() == 64;
    for (unsigned i = 0; hex && i < p.length(); i++) hex = isxdigit((unsigned char)p[i]);
    if (!in["ssid"].is<String>() || !in["password"].is<String>() || s.length() < 1 || s.length() > 32 || !utf8(s) || !utf8(p) || !((p.length() >= 8 && p.length() <= 63) || hex)) {
      out["ok"] = false; out["error"] = "invalid_wifi";
    } else if (trial.load() != WifiTrial::IDLE) {
      out["ok"] = false; out["error"] = "wifi_busy";
    } else {
      memcpy(pendingSsid, s.c_str(), s.length() + 1);
      memcpy(pendingPassword, p.c_str(), p.length() + 1);
      failed.store(false);
      safeError.store(Error::NONE);
      cloud.store(Cloud::WAITING);
      trial.store(WifiTrial::REQUESTED);
      out["accepted"] = true;
    }
  } else {
    out["ok"] = false; out["error"] = "unknown_op";
  }
  reply(out);
}

// setup 의 LCD·DHT·Wi-Fi 대기 중에도 USB 에 답한다. Wi-Fi API·NVS 는 호출하지 않는다.
void usbWorker(void *) {
  String frame;
  frame.reserve(1024);
  bool discardFrame = false;
  for (;;) {
    unsigned budget = 256;
    while (Serial.available() && budget--) {
      char c = Serial.read();
      if (c == '\n') {
        if (discardFrame) {
          JsonDocument out;
          out["v"] = 1; out["id"] = nullptr; out["ok"] = false; out["error"] = "frame_too_large";
          reply(out);
        } else if (frame.length()) command(frame);
        frame = ""; discardFrame = false;
      } else if (!discardFrame) {
        if (frame.length() >= 1024) { frame = ""; discardFrame = true; }
        else frame += c;
      }
    }
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}
void finishTrial() {
  memset(pendingSsid, 0, sizeof(pendingSsid));
  memset(pendingPassword, 0, sizeof(pendingPassword));
  trial.store(WifiTrial::IDLE);  // 버퍼를 지운 뒤에만 다음 USB 요청을 받는다
}
}  // 내부 상태는 이 번역 단위에서만 사용

void personalLinkBegin() {
  factoryReady = factoryConfigValid();
  prefs.begin("personal", false);
  wifiConfigured.store(prefs.getBool("configured", false));
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  xTaskCreate(usbWorker, "personal-usb", 8192, nullptr, 1, nullptr);
}

bool personalLinkBusy() {
  return trial.load() != WifiTrial::IDLE;
}

bool personalLinkSavedWifi(String &ssid, String &password) {
  if (!prefs.getBool("configured", false)) return false;
  ssid = prefs.getString("ssid");
  password = prefs.getString("password");
  return true;
}

bool personalLinkWifi() {
  wifiConnected.store(WiFi.status() == WL_CONNECTED);
  if (trial.load() == WifiTrial::REQUESTED) {
    cloud.store(Cloud::WAITING);
    safeError.store(Error::NONE);
    WiFi.disconnect(false, false);
    uint32_t disconnectStarted = millis();
    // 옛 연결이 늦게 끊겨 새 망 연결 성공으로 오판하지 않도록 기다린다.
    while (WiFi.status() == WL_CONNECTED && uint32_t(millis() - disconnectStarted) < 2000) delay(10);
    wifiConnected.store(false);
    WiFi.begin(pendingSsid, pendingPassword);
    connectStarted = millis();
    trial.store(WifiTrial::CONNECTING);
  } else if (trial.load() == WifiTrial::CONNECTING) {
    if (WiFi.status() == WL_CONNECTED && WiFi.SSID() == pendingSsid) {
      // 모든 항목의 기록 길이를 확인한 뒤에만 저장 완료로 표시한다.
      bool stored = prefs.putBool("configured", false) == 1;
      if (stored) stored = prefs.putString("ssid", pendingSsid) == strlen(pendingSsid);
      if (stored) stored = prefs.putString("password", pendingPassword) == strlen(pendingPassword);
      if (stored) stored = prefs.putBool("configured", true) == 1;
      if (!stored) prefs.putBool("configured", false);
      wifiConfigured.store(stored);
      safeError.store(stored ? Error::NONE : Error::WIFI_STORAGE_FAILED);
      failed.store(false);
      wifiConnected.store(true);
      finishTrial();
      return stored;
    }
    if (uint32_t(millis() - connectStarted) >= 25000) {
      WiFi.disconnect(false, false);
      wifiConnected.store(false);
      failed.store(true);
      safeError.store(Error::WIFI_CONNECTION_FAILED);
      finishTrial();
    }
  }
  return false;
}

void personalLinkSend(float temp, float hum, int soil, int light) {
  wifiConnected.store(WiFi.status() == WL_CONNECTED);
  if (!factoryReady || personalLinkBusy() || !wifiConnected.load() || time(nullptr) < 1700000000) {
    cloud.store(Cloud::WAITING);
    return;
  }
  if (uint32_t(millis() - lastSend) < 5000) return;
  lastSend = millis();
  JsonDocument body;
  body["firmware"] = "personal-1";
  if (isfinite(temp)) body["temperature"] = temp; else body["temperature"] = nullptr;
  if (isfinite(hum)) body["humidity"] = hum; else body["humidity"] = nullptr;
  body["soil"] = soil;
  if (light >= 0) body["light"] = light; else body["light"] = nullptr;
  String payload;
  serializeJson(body, payload);

  bool ok = false;
  int code = 0;
  WiFiClientSecure tls;
  tls.setCACert(ROOT_CA_PEM);
  tls.setHandshakeTimeout(4);
  HTTPClient http;
  http.setConnectTimeout(3000);
  http.setTimeout(3000);
  if (http.begin(tls, String(PERSONAL_API_ORIGIN) + "/api/personal/device/heartbeat")) {
    http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
    http.addHeader("X-Device-Id", DEVICE_ID);
    http.addHeader("Content-Type", "application/json");
    code = http.POST(payload);
    if (code == 200) {
      JsonDocument response;
      ok = !deserializeJson(response, http.getString()) && response["ok"].is<bool>() && response["ok"].as<bool>();
    }
    http.end();
  }
  // 전송 중 들어온 새 Wi-Fi 요청에는 이전 망의 늦은 결과를 적용하지 않는다.
  if (!personalLinkBusy()) {
    cloud.store(ok ? Cloud::ONLINE : Cloud::ERROR);
    Error previous = safeError.load();
    if (previous != Error::WIFI_STORAGE_FAILED)
      safeError.compare_exchange_strong(previous, ok ? Error::NONE : Error::CLOUD_UNAVAILABLE);
  }
  Serial.printf("[PERSONAL] 측정값 전송 %s (HTTP %d)\n", ok ? "성공" : "실패", code);
}
#endif
