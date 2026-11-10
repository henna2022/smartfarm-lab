#pragma once
// 시험용 겸용 키트 설정. include/config_combo.h 로 복사하며 .gitignore 대상이다.
// 개인 신원은 create-kit.mjs 가 만든 config_personal.h 를 include/ 에 둔다.
// 핀·보정·주기는 수업용과 같은 키트라 config_edu.example.h 값을 그대로 쓰고 아래만 바꾼다.
#define DEVICE_NUM 0              // 지터 계산용. 0 이면 펌프 1회 4초
#include "config_edu.example.h"

// [필수] WiFi: 구울 때 넣는 기본망. 웹에서 USB 로 넣은 망이 있으면 그쪽을 먼저 쓴다
#undef WIFI_SSID
#undef WIFI_PASSWORD
#undef WIFI_SSID2
#undef WIFI_PASSWORD2
#define WIFI_SSID "YOUR_DEFAULT_WIFI_SSID"
#define WIFI_PASSWORD "YOUR_DEFAULT_WIFI_PASSWORD"
#define WIFI_SSID2 ""
#define WIFI_PASSWORD2 ""

// [필수] 신버전 Supabase(smartfarm-lab-v2) URL·공개(anon) 키. 키트 키(kit_keys)를 만든 키트는 공개 키 경로가 막힌다
#undef SUPABASE_URL
#undef SUPABASE_API_KEY
#define SUPABASE_URL "https://xxxxxxxxxxxx.supabase.co"
#define SUPABASE_API_KEY "your-v2-project-anon-key"

// [필수] 기관 키트 이름 = v2 devices.id (<기관코드>-NN)
#undef DEVICE_ID
#define DEVICE_ID "makenew-01"
#undef LCD_TITLE
#define LCD_TITLE "SMARTFARM LAB"

// 창문 서보(MG90S, GPIO 26)가 없는 키트는 아래 두 줄의 주석을 푼다. 그대로 두면 26번에 서보 신호를 내고 26번 탐구 펄스를 건너뛴다
// #undef WINDOW_PIN
// #define WINDOW_PIN -1
