# 개인용 스마트팜 펌웨어

학교용 `firmware/`와 독립적인 ESP32 PlatformIO 프로젝트입니다. 개인용 Next 서버로 센서값만 전송합니다. 이메일, 학교 Supabase 주소·키, 원격 제어를 사용하지 않습니다. 브라우저의 키트 연결 코드는 서버에서 확인하며 USB에는 장치 토큰을 노출하지 않습니다.

## 공장 설정과 빌드

1. `include/config_personal.example.h`를 `include/config_personal.h`로 복사합니다.
2. 공장에서 발급한 UUID `DEVICE_ID`, 무작위 64자리 16진수 `DEVICE_TOKEN`, HTTPS `PERSONAL_API_ORIGIN`(끝 `/` 제외), 해당 서버의 신뢰 루트 인증서 `ROOT_CA_PEM`을 넣습니다. 서버에도 동일한 장치 등록이 필요합니다. 예제의 0 토큰은 사용하지 마세요.
3. 이 폴더에서 `pio run`으로 컴파일합니다. 실제 업로드는 별도 공장 작업입니다. 비밀 설정, 빌드 산출물은 Git에서 제외됩니다.

인증서 검증을 항상 사용합니다. NTP 시간이 아직 준비되지 않았거나 HTTPS 인증서·서버 응답 검증이 실패하면 온라인으로 표시하지 않습니다. 정상 시간 동기화를 위해 인터넷 NTP 접근이 필요합니다. 루트 인증서 교체 시 펌웨어도 갱신해야 합니다.

## PC USB Wi-Fi 설정

115200 baud, UTF-8, 줄바꿈(`\n`)으로 구분한 JSON을 사용합니다. 요청은 최대 1024바이트(줄바꿈 제외), `v:1`, UUID `id`, `op`가 필요합니다. 응답에도 같은 `id`를 돌려줍니다. 파싱 불가·너무 긴 프레임처럼 ID를 신뢰할 수 없는 경우 `id:null`입니다. ESP32 ROM의 리셋 부팅 메시지는 JSON이 아니므로 브라우저에서 무시합니다.

```json
{"v":1,"id":"8d8443fb-6555-4b01-b53e-d3f7af7536ce","op":"hello"}
{"v":1,"id":"8d8443fb-6555-4b01-b53e-d3f7af7536ce","ok":true,"deviceId":"…","firmware":"personal-1","wifi":"disconnected","provisioned":true,"wifiConfigured":false}
```

`wifi.set`은 `ssid`, `password`를 받습니다. SSID는 UTF-8 1–32바이트, 비밀번호는 UTF-8 8–63바이트 또는 64자리 16진수입니다. ESP32는 2.4GHz Wi-Fi를 사용합니다.

```json
{"v":1,"id":"8d8443fb-6555-4b01-b53e-d3f7af7536ce","op":"wifi.set","ssid":"My WiFi","password":"example-password"}
{"v":1,"id":"8d8443fb-6555-4b01-b53e-d3f7af7536ce","ok":true,"accepted":true}
```

접수 응답은 연결 성공을 뜻하지 않습니다. 새 UUID로 `status`를 1초마다 조회합니다. `wifi`는 `connecting|connected|failed|disconnected`, `cloud`는 `online|waiting|error`입니다. 연결 시도는 25초 후 실패합니다. 연결 중 추가 설정 요청은 `wifi_busy`로 거절합니다. 비밀번호는 출력·응답하지 않습니다. 성공한 설정만 NVS에 저장하고 다음 부팅에서 재사용합니다. 실패하면 이전 저장 설정은 유지되며 재부팅 시 다시 사용합니다. `hello.provisioned`는 Wi-Fi 설정 여부와 무관한 공장 설정 준비 여부입니다. 유효한 UUID·무작위 형식의 토큰·실제 HTTPS origin·파싱 가능한 CA 루트가 있어야 참이며, 예제 설정은 거짓입니다. `wifiConfigured`는 저장된 Wi-Fi 설정 존재 여부입니다. 저장 성공 여부를 확인하고 모든 NVS 기록이 완료된 경우만 설정 완료로 표시합니다. 저장 실패는 `wifi_storage_failed`로 표시합니다. 저장된 정상 Wi-Fi는 연결 실패·일시적 단절 후 30초부터 최대 5분 간격으로 재접속합니다. 새 설정 시도가 실패하면 자동 재시도하지 않으며 사용자가 다시 시도해야 합니다.

안전한 오류 코드: `invalid_json`, `invalid_request`, `unknown_op`, `invalid_wifi`, `wifi_busy`, `frame_too_large`, `wifi_connection_failed`, `wifi_storage_failed`, `cloud_unavailable`. 명령 오류 응답은 `ok:false,error`를 포함합니다. 정상 상태 응답은 `ok:true`와 함께 현재 상태의 오류 코드를 포함할 수 있습니다.

## 센서와 서버 통신

5초마다 `/api/personal/device/heartbeat`에 `Authorization: Bearer DEVICE_TOKEN`, `X-Device-Id: DEVICE_ID`와 JSON을 전송합니다.

```json
{"firmware":"personal-1","temperature":23.0,"humidity":51.0,"soil":40.0,"light":80.0}
```

DHT11(GPIO25)의 유효하지 않은 측정값은 `null`입니다. 토양수분(GPIO34)은 dry 2530/wet 950, 조도(GPIO35)는 dark 4095/bright 850 기준 상대 0–100%이며 물리적 절대 단위가 아닙니다. HTTP 200과 `{ "ok": true }`를 모두 확인한 경우만 `cloud:online`입니다. HTTPS는 별도 작업에서 제한된 연결·응답 시간으로 실행하여 USB 설정을 막지 않습니다. Wi-Fi 설정 중 새 전송을 중단하며 이미 진행 중인 전송의 늦은 결과는 무시합니다.

## 안전 범위

팬 GPIO19, 펌프 GPIO23, 추가 조명 GPIO18과 네오픽셀 GPIO4(30개)는 시작 시 모두 꺼집니다. 이 프로젝트에는 액추에이터 제어 기능이 없습니다. ESP32 기본 저전압 리셋 보호를 끄지 않습니다. 리셋·부팅·전압 강하 중 안전은 하드웨어 풀다운과 적절한 전원 공급으로 보장해야 하며, 펌웨어만으로 보장되지 않습니다. NVS Wi-Fi와 플래시의 공장 토큰은 기본 구성에서 암호화되지 않으므로 배포 제품은 공장 보안 부팅·플래시 암호화 및 물리 접근 정책을 별도로 적용해야 합니다.

이번 구현 검증은 컴파일까지이며 실제 보드의 USB 연결, Wi-Fi, 인증서, 센서값, 전원 안전 검증은 별도로 필요합니다.
