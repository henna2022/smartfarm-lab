#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <Adafruit_NeoPixel.h>
#include <time.h>
#include <atomic>
#include <mbedtls/x509_crt.h>
#include "config_personal.h"

// Dedicated personal firmware: never include education credentials or control code.
DHT dht(25, DHT11);
Adafruit_NeoPixel pixels(30, 4, NEO_GRB + NEO_KHZ800);
Preferences prefs;
String frame, pendingSsid, pendingPassword;
bool discardFrame = false, connecting = false, failed = false;
bool factoryReady = false, retrySaved = false;
uint32_t retryAt = 0, retryDelay = 30000;
uint32_t connectStarted = 0, lastSample = 0;
std::atomic<uint32_t> generation{0};
std::atomic<bool> cloudAllowed{false};
String cloud = "waiting", safeError;
struct CloudJob { char body[256]; uint32_t generation; };
struct CloudResult { bool ok; uint32_t generation; };
QueueHandle_t jobs, results;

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
const char* wifiState() {
  if(connecting) return "connecting";
  if(WiFi.status()==WL_CONNECTED) return "connected";
  return failed ? "failed" : "disconnected";
}
void reply(JsonDocument &out) { serializeJson(out,Serial); Serial.println(); }
void command(const String &line) {
  JsonDocument in,out; out["v"]=1; out["id"]=nullptr;
  if(deserializeJson(in,line)) {out["ok"]=false;out["error"]="invalid_json";reply(out);return;}
  if(in["id"].is<String>() && uuid(in["id"].as<String>())) out["id"]=in["id"];
  if(!in["v"].is<int>() || in["v"].as<int>()!=1 || out["id"].isNull() || !in["op"].is<String>()) {
    out["ok"]=false;out["error"]="invalid_request";reply(out);return;
  }
  String op=in["op"].as<String>(); out["ok"]=true;
  if(op=="hello") {
    out["deviceId"]=DEVICE_ID;out["firmware"]="personal-1";
    out["wifi"]=WiFi.status()==WL_CONNECTED ? "connected":"disconnected";
    out["provisioned"]=factoryReady;
    out["wifiConfigured"]=prefs.getBool("configured",false);
  } else if(op=="status") {
    out["wifi"]=wifiState();out["cloud"]=cloud;
    if(safeError.length()) out["error"]=safeError;
  } else if(op=="wifi.set") {
    String s=in["ssid"].as<String>(),p=in["password"].as<String>();
    bool hex=p.length()==64; for(unsigned i=0;hex && i<p.length();i++)hex=isxdigit((unsigned char)p[i]);
    if(!in["ssid"].is<String>() || !in["password"].is<String>() || s.length()<1 || s.length()>32 || !utf8(s) || !utf8(p) || !((p.length()>=8 && p.length()<=63)||hex)) {
      out["ok"]=false;out["error"]="invalid_wifi";
    } else if(connecting) {out["ok"]=false;out["error"]="wifi_busy";}
    else {
      retrySaved=false;cloudAllowed=false;generation++;connecting=true;failed=false;cloud="waiting";safeError="";
      pendingSsid=s;pendingPassword=p;connectStarted=millis();
      WiFi.disconnect(false,false);WiFi.begin(s.c_str(),p.c_str());out["accepted"]=true;
    }
  } else {out["ok"]=false;out["error"]="unknown_op";}
  reply(out);
}
void cloudWorker(void*) {
  CloudJob job;
  for(;;) if(xQueueReceive(jobs,&job,portMAX_DELAY)==pdTRUE) {
    bool ok=false;
    if(factoryReady && cloudAllowed.load() && job.generation==generation.load() && WiFi.status()==WL_CONNECTED && time(nullptr)>1700000000) {
      WiFiClientSecure tls; tls.setCACert(ROOT_CA_PEM);tls.setHandshakeTimeout(4);
      HTTPClient http;http.setConnectTimeout(3000);http.setTimeout(3000);
      String origin=PERSONAL_API_ORIGIN;
      if(origin.startsWith("https://") && http.begin(tls,origin+"/api/personal/device/heartbeat")) {
        http.addHeader("Authorization",String("Bearer ")+DEVICE_TOKEN);
        http.addHeader("X-Device-Id",DEVICE_ID);http.addHeader("Content-Type","application/json");
        if(http.POST((uint8_t*)job.body,strlen(job.body))==200) {
          JsonDocument response;ok=!deserializeJson(response,http.getString()) && response["ok"].is<bool>() && response["ok"].as<bool>();
        }
        http.end();
      }
    }
    CloudResult result{ok,job.generation};xQueueOverwrite(results,&result);
  }
}
void setup() {
  // Keep ESP32 brownout protection enabled. Hardware must hold actuator gates low during reset.
  for(int pin : {18,19,23}) {digitalWrite(pin,LOW);pinMode(pin,OUTPUT);}
  pixels.begin();pixels.clear();pixels.show();
  Serial.begin(115200);frame.reserve(1024);dht.begin();analogReadResolution(12);
  factoryReady=factoryConfigValid();
  prefs.begin("personal",false);WiFi.persistent(false);WiFi.mode(WIFI_STA);WiFi.setAutoReconnect(false);
  configTime(0,0,"pool.ntp.org","time.google.com");
  if(prefs.getBool("configured",false)) {
    String s=prefs.getString("ssid"),p=prefs.getString("password");
    WiFi.begin(s.c_str(),p.c_str());connecting=true;retrySaved=true;connectStarted=millis();
  }
  jobs=xQueueCreate(1,sizeof(CloudJob));results=xQueueCreate(1,sizeof(CloudResult));
  xTaskCreate(cloudWorker,"personal-https",12288,nullptr,1,nullptr);
}
void loop() {
  unsigned budget=256;
  while(Serial.available() && budget--) {
    char c=Serial.read();
    if(c=='\n') {
      if(discardFrame) {JsonDocument out;out["v"]=1;out["id"]=nullptr;out["ok"]=false;out["error"]="frame_too_large";reply(out);}
      else if(frame.length()) command(frame);
      frame="";discardFrame=false;
    } else if(!discardFrame) {
      if(frame.length()>=1024) {frame="";discardFrame=true;}
      else frame+=c;
    }
  }
  if(connecting) {
    if(WiFi.status()==WL_CONNECTED) {
      safeError="";
      if(pendingSsid.length()) {
        bool stored=prefs.putBool("configured",false)==1;
        if(stored) stored=prefs.putString("ssid",pendingSsid)==pendingSsid.length();
        if(stored) stored=prefs.putString("password",pendingPassword)==pendingPassword.length();
        if(stored) stored=prefs.putBool("configured",true)==1;
        if(!stored) {prefs.putBool("configured",false);safeError="wifi_storage_failed";}
        retrySaved=stored;
      }
      retryDelay=30000;retryAt=millis();failed=false;
      pendingSsid="";pendingPassword="";connecting=false;
    } else if(uint32_t(millis()-connectStarted)>=25000) {
      WiFi.disconnect(false,false);pendingSsid="";pendingPassword="";
      connecting=false;failed=true;safeError="wifi_connection_failed";
      retryAt=millis();
    }
  }
  if(retrySaved && !connecting && WiFi.status()!=WL_CONNECTED && uint32_t(millis()-retryAt)>=retryDelay) {
    String s=prefs.getString("ssid"),p=prefs.getString("password");
    cloudAllowed=false;generation++;WiFi.disconnect(false,false);WiFi.begin(s.c_str(),p.c_str());
    connecting=true;connectStarted=millis();retryAt=millis();
    retryDelay=min(uint32_t(300000),retryDelay*2);
  }
  CloudResult result;
  if(xQueueReceive(results,&result,0)==pdTRUE && result.generation==generation && !connecting && WiFi.status()==WL_CONNECTED) {
    cloud=result.ok ? "online":"error";if(safeError!="wifi_storage_failed") safeError=result.ok ? "":"cloud_unavailable";
  }
  cloudAllowed=factoryReady && !connecting && WiFi.status()==WL_CONNECTED;
  if(!cloudAllowed.load()) cloud="waiting";
  if(factoryReady && !connecting && WiFi.status()==WL_CONNECTED && uint32_t(millis()-lastSample)>=5000) {
    lastSample=millis();JsonDocument body;body["firmware"]="personal-1";
    float t=dht.readTemperature(),h=dht.readHumidity();
    if(isfinite(t))body["temperature"]=t;else body["temperature"]=nullptr;
    if(isfinite(h))body["humidity"]=h;else body["humidity"]=nullptr;
    body["soil"]=constrain((2530-analogRead(34))*100.0f/(2530-950),0.0f,100.0f);
    body["light"]=constrain((4095-analogRead(35))*100.0f/(4095-850),0.0f,100.0f);
    CloudJob job{};job.generation=generation.load();serializeJson(body,job.body,sizeof(job.body));
    if(uxQueueMessagesWaiting(jobs)==0)xQueueSend(jobs,&job,0);
  }
  delay(1);
}
