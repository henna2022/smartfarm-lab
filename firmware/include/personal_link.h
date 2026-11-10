#pragma once
#include <Arduino.h>

void personalLinkBegin();                                    // setup: Serial.begin 직후 한 번
bool personalLinkBusy();                                     // USB 로 받은 새 Wi-Fi 시험 중
bool personalLinkWifi();                                     // loop 맨 앞, 새 망을 저장했으면 true
bool personalLinkSavedWifi(String &ssid, String &password);   // USB 로 저장된 망 읽기
void personalLinkSend(float temp, float hum, int soil, int light);  // 측정마다 호출, 5초 간격 전송
