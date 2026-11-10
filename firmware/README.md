# firmware: 간이 스마트팜 키트(ESP32) 펌웨어

수업용 간이 스마트팜 키트 **16+1대**(esp32-00~16)의 ESP32 펌웨어 (PlatformIO / Arduino framework).

각 보드는 DHT11(온·습도)·정전식 토양수분 센서를 읽어 교육용 Supabase에 직접 POST하고,
`devices` 테이블의 제어 상태(LED·팬·펌프)를 폴링해 액추에이터를 구동합니다.
device_id는 빌드 환경(`edu00`~`edu16`)에 따라 `esp32-00`~`esp32-16`으로 자동 생성됩니다.

> 2026-07-23 구 저장소(hexa-smart-farm)에서 이관됐습니다. 구 저장소는 보관용(read-only)이며,
> 이관 전 구형 보드(배선 상이: DHT=33/SOIL=32)의 이력도 그쪽에만 남아 있습니다.

## 빠른 시작

```bash
cd /Users/henna/Desktop/smartfarm-lab/firmware

# 1) 설정 파일 생성 (자격증명은 커밋되지 않음 — .gitignore 대상)
cp include/config_edu.example.h include/config_edu.h
#    → WIFI_SSID / WIFI_PASSWORD / SUPABASE_URL / SUPABASE_API_KEY(anon) 채우기

# 2) 빌드 & 업로드 (기본 env는 edu01)
pio run -e edu01 -t upload

# 3) 16대 일괄 플래시 (보드를 한 대씩 꽂아가며 진행)
./scripts/flash_edu.sh          # 1번부터
./scripts/flash_edu.sh 7 12     # 7~12번만
```

- `edu00` = **교사 테스트 보드** (수업용 16대와 별도, device_id `esp32-00`)
- 상세 프로비저닝 절차·체크리스트: [`docs/edu-provisioning.md`](docs/edu-provisioning.md)
- 배선: [`docs/wiring.md`](docs/wiring.md)

## 시험용 겸용 키트(combo)

한 보드로 기관 v2 제어와 개인 센서 전송을 함께 시험합니다. 수업용 16대에는 쓰지 않습니다.

1. 저장소 루트에서 `node scripts/personal/create-kit.mjs --origin https://test.smartfarm-lab.com --ca <ISRG Root X1 PEM> --name '시험 키트'`로 발급합니다(`--ca`에는 PEM 파일 경로). 생성된 `personal/secrets/<uuid>/config_personal.h`를 `firmware/include/`로 복사합니다.
2. `firmware/`에서 `cp include/config_combo.example.h include/config_combo.h` 후 Wi-Fi·v2 URL·공개 키·키트 이름을 채웁니다.
3. 같은 폴더에서 `pio run -e combo -t upload`로 굽습니다.
4. 부팅 시 LCD 1행의 키트 이름, 시리얼의 `[OK]`(기관)·`[PERSONAL]`(개인) 전송 결과를 확인합니다.

- 서버 쪽: 기관 키트가 v2 `devices`에 있고 키트 키가 없어야 합니다(O-02).
- 개인 키트가 개인 DB에 등록되고 시험 사이트에 `PERSONAL_SUPABASE_URL`·`PERSONAL_SUPABASE_SERVICE_KEY`가 있어야 합니다.

## 핀맵 (간이 스마트팜 키트, 실측 2026-07-23)

| 기능 | GPIO | 비고 |
|---|---|---|
| DHT11 DATA | 25 | pindiag 스캔으로 실측 확정 |
| 토양수분 (ADC) | 34 | ADC1 전용이라 WiFi 사용 중 ADC2 불가. 보정: DRY=2530 / WET=950 |
| 네오픽셀 스트립 | 4 | 30개, 식물생장 LED |
| 추가 LED 조명 | 18 | 네오픽셀과 별개, digitalWrite HIGH-active |
| 환기팬 | 19 | 연속 동작, `fan_on` 토글 |
| 워터펌프 | 23 | 1회 급수 시퀀스 전용, 1회 4000ms (`PUMP_RUN_MS`) |
| 창문 서보 MG90S (자체 키트) | 26 | `window_open` 토글, 자동화 중엔 환기팬과 함께. 서보 없는 키트는 `WINDOW_PIN` 을 빼면 예전 그대로 |
| 1602 LCD (I2C) | SDA=21, SCL=22 | 주소 0x27 |

## 진단 도구

배선이 의심될 때 쓰는 전용 빌드 env (본 펌웨어와 독립, 가드 매크로로 분리):

- **`pindiag`**: DHT11 DATA 핀 + ADC 핀 스캔.
  `pio run -e pindiag -t upload` → 시리얼에서 `[FOUND]` 라인 확인.
- **`actdiag`**: 액추에이터(팬·워터펌프 등) GPIO 스윕.
  `pio run -e actdiag -t upload` → LCD/시리얼의 "GPIO NN" 표시를 보며
  팬·펌프가 반응하는 순간의 번호 기록.

## 시리얼 판독 팁 (pyserial)

pyserial로 모니터링할 때는 반드시 **DTR/RTS를 끄고** 여세요.
기본값(둘 다 True)이면 ESP32 자동 부트로더 회로가 **보드를 리셋 상태로 홀드**합니다.

```python
import serial
ser = serial.Serial()
ser.port = "/dev/cu.usbserial-XXXX"
ser.baudrate = 115200
ser.dtr = False   # 열기 전에 설정!
ser.rts = False
ser.open()
```

보드를 소프트웨어로 리부팅하려면 RTS를 잠깐 펄스:

```python
ser.rts = True; time.sleep(0.1); ser.rts = False
```

## 하드웨어 노트

- **NC-150 USB 웹캠은 보드에 직결 불가**. ESP32-WROOM-32D에는 USB 호스트
  컨트롤러가 없습니다. 웹캠 영상은 별도 호스트(PC 등)에서 처리해야 합니다.
- WiFi는 **2.4GHz만** 지원합니다.
- 업로드 실패 시 데이터 전송 가능한 USB 케이블인지, CH340/CP210x 드라이버
  설치 여부를 확인하세요 (`docs/edu-provisioning.md` ① 참고).

## 디렉터리 구조

```
include/config_edu.example.h   설정 예제 (이걸 config_edu.h로 복사)
src/main.cpp                   본 펌웨어 (센서 POST + 제어 폴링)
src/pindiag/  src/actdiag/     진단 전용 빌드
scripts/flash_edu.sh           16대 일괄 플래시 스크립트
docs/                          프로비저닝·배선 문서
```

`include/config_edu.h` (실제 자격증명)는 `.gitignore` 대상이라
저장소에 포함되지 않습니다.
