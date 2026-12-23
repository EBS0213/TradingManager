# API 키 준비 방법

이 저장소에는 API 키, 비밀번호, 개인 기록이 들어 있지 않습니다. 키를 읽어 오는 코드는 그대로 있으므로, 아래 순서대로 본인의 키를 넣으면 됩니다.

키가 하나도 없어도 설치와 실행은 됩니다. 키가 필요한 기능만 비어 보입니다.

## 한눈에 보기

| 이름 | 용도 | 비용 | 준비 |
|---|---|---|---|
| `DART_KEY` | 한국 기업 공시·재무제표 | 무료 | 권장 |
| `FRED_API_KEY` | 미국 금리·물가·GDP·버핏지수 | 무료 | 권장 |
| `SEC_UA` | 미국 공시 조회용 연락처 (API 키가 아님) | 무료 | 권장 |
| `ECOS_API_KEY` | 한국 경제지표 | 무료 | 선택 |
| `ROIC_API_KEY` | 미국 컨퍼런스콜 원문 | 무료 | 선택 |
| `ANTHROPIC_API_KEY` | AI 분석, 뉴스 브리핑 | 유료 | 선택 |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | 텔레그램 알림 | 무료 | 선택 |

## 1. 먼저 설치하기

키보다 설치가 먼저입니다. [README](../README.md)를 따라 macOS는 `Install-macOS.command`, Windows는 `Install-Windows.cmd`를 실행하면 `web/.env.local` 파일이 자동으로 생깁니다. API 키는 이 파일에 넣습니다.

> **주의:** `web/.env.local`을 설치 전에 직접 만들지 마세요. 설치 프로그램이 기존 설치로 판단하고 멈춥니다. `web/.env.example`은 이름을 보여 주는 견본이니 복사해서 쓰지 마세요.

## 2. 키를 넣는 방법

저장소를 내려받은 폴더에서 파일을 엽니다.

macOS 터미널:

```sh
open -e web/.env.local
```

Windows 명령 프롬프트:

```bat
notepad web\.env.local
```

파일 맨 아래에 다음 줄을 붙여 넣고, 발급받은 키를 큰따옴표 안에 적습니다. 쓰지 않을 항목은 `""` 그대로 두면 됩니다.

```sh
DART_KEY=""
FRED_API_KEY=""
ECOS_API_KEY=""
SEC_UA=""
TELEGRAM_BOT_TOKEN=""
TELEGRAM_CHAT_ID=""
BRIEF_MODEL=""
```

`ANTHROPIC_API_KEY`와 `TM26_PAID_AI_ENABLED`는 설치할 때 이미 만들어져 있습니다. 새로 추가하지 말고 원래 있는 줄의 값을 고치세요.

- 값은 반드시 큰따옴표로 감쌉니다. `DART_KEY="abc123"`은 맞고 `DART_KEY=abc123`은 틀립니다. 따옴표가 없으면 자료 수집과 챗봇이 멈춥니다.
- 등호(`=`) 앞뒤에 빈칸을 넣지 않습니다.
- 같은 이름을 두 번 적지 않습니다.
- 이 파일은 다른 사람에게 보내거나 GitHub에 올리지 않습니다.

저장한 뒤 프로그램을 다시 시작하면 새 값이 적용됩니다. Windows에서는 실행 창에서 `Ctrl+C`로 종료하고 `Start-Windows.cmd`를 다시 실행하세요. macOS에서는 아래를 실행합니다.

```sh
launchctl kickstart -k gui/$(id -u)/com.tm26.local.web
```

## 3. 준비할 값

### `DART_KEY` (권장): 한국 전자공시, 금융감독원 OpenDART

- 쓰는 곳: 한국 기업 공시와 재무제표
- 받는 곳: <https://opendart.fss.or.kr> > 인증키 신청/관리 > 인증키 신청
- 비용: 무료 (사용량 한도가 있음)
- 모양: 영문 소문자와 숫자 40자리
- 없으면: 한국 공시와 재무 자료가 비어 있음

### `FRED_API_KEY` (권장): 미국 경제지표, 세인트루이스 연방준비은행

- 쓰는 곳: 미국 금리, 물가, GDP, 버핏지수
- 받는 곳: <https://fredaccount.stlouisfed.org/apikeys> (가입 후 Request API Key)
- 비용: 무료
- 모양: 영문 소문자와 숫자 32자리
- 없으면: 미국 거시지표와 국채금리 일부가 비어 있음

### `SEC_UA` (권장): 미국 공시 조회용 연락처

- API 키가 아니라 본인 이름과 이메일입니다. 예: `SEC_UA="Hong Gildong hong@example.com"`
- 쓰는 곳: 미국 기업 공시, 재무, 업종 자료
- 이유: 미국 증권거래위원회(SEC)는 자동 조회에 연락처를 요구합니다. 비워 두면 프로그램 제작자의 연락처로 조회되므로 본인 것으로 바꿔 주세요.

### `ECOS_API_KEY` (선택): 한국 경제지표, 한국은행

- 쓰는 곳: 한국 거시지표
- 받는 곳: <https://ecos.bok.or.kr/api/> > 인증키 신청
- 비용: 무료
- 없으면: 한국 거시지표 칸만 건너뜀

### `ROIC_API_KEY` (선택): 미국 컨퍼런스콜 원문, ROIC.ai

- 쓰는 곳: 종목 화면의 컨퍼런스콜 탭. 회사별 최근 2개 분기의 영어 원문
- 받는 곳: <https://www.roic.ai/dashboard> (가입한 뒤 API 키 복사)
- 비용: 무료 요금제로 충분함 (1분에 5번까지 요청)
- 넣는 법: 파일을 고치지 않고 프로그램의 **설정 → 컨퍼런스콜 키**에 붙여 넣으면 됨. 다시 시작할 필요 없음. `web/.env.local`에 `ROIC_API_KEY="..."`로 적으면 그 값이 먼저 적용됨
- 주의: 키는 본인만 쓰고 다른 사람과 나누지 않음. 받은 원문과 번역을 다른 곳에 올리거나 팔지 않음
- 번역·요약: **설정 → 로컬 AI 준비**를 마치면 이 컴퓨터에서 처리함. 준비하지 않으면 영어 원문만 보임
- 없으면: 회사 IR 홈페이지와 SEC 공시 링크만 보임

### `ANTHROPIC_API_KEY` (선택, 유료): Claude API

- 쓰는 곳: 터미널의 AI 분석, 뉴스 브리핑
- 받는 곳: <https://platform.claude.com/settings/keys> > Create key
- 비용: 쓴 만큼 본인 계정에서 결제됨. Settings > Billing에서 크레딧을 먼저 구입
- 켜는 법: 키를 넣고 `TM26_PAID_AI_ENABLED="1"`로 바꿔야 작동함 (기본값 `"0"`)
- 참고: 키는 만들 때 한 번만 보이므로 바로 복사해 두세요. `BRIEF_MODEL`은 쓸 모델 이름이며, 비워 두면 자동으로 고릅니다.
- 없으면: 외부 AI 기능만 꺼짐. 로컬 챗봇은 별개

### `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (선택): 텔레그램 알림

- 쓰는 곳: 브리핑과 종목 알림을 본인 텔레그램으로 받기 (정해진 시각에 자동으로 보내는 예약은 설치에 포함되지 않음)
- 토큰: 텔레그램에서 @BotFather에게 `/newbot`을 보내면 발급됨
- 방 번호: 만든 봇에게 아무 말이나 보낸 뒤 브라우저에서 `https://api.telegram.org/bot<본인토큰>/getUpdates`를 열어 `"chat":{"id":` 뒤의 숫자를 적음 (그룹이면 봇을 그룹에 초대하고 앞의 `-`도 포함)
- 비용: 무료
- 없으면: 알림만 보내지 않음

## 4. 지금은 준비하지 않아도 되는 항목

| 이름 | 설명 |
|---|---|
| `KIS_APP_KEY`, `KIS_APP_SECRET` | 한국투자증권 시세. 연결 코드만 있고 현재 화면은 쓰지 않음. 쓰려면 <https://apiportal.koreainvestment.com>에서 실전용 키 신청 (계좌 필요) |
| `RESEND_API_KEY`, `MAIL_FROM` | 회원가입 인증 메일용. 로그인 없는 로컬 설치에서는 쓰지 않음. 받는 곳 <https://resend.com> |
| `KRX_ID`, `KRX_PW` | 한국거래소 계정. 없으면 네이버 금융에서 자동으로 받음 |
| `CRON_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | 인터넷 서버에 직접 올려 운영할 때만 사용 |
| `DART_API_KEY`, `KIS_ENV`, `CARDNEWS_TELEGRAM_*` | 이 저장소에 없는 별도 자동화에서 쓰던 이름 |

아래 값은 설치할 때 자동으로 만들어집니다. 고치거나 지우지 마세요.

`DATABASE_URL`, `AUTH_SECRET`, `SCREENER_KEY`, `TM26_LOCAL_TOKEN`, `TM26_CHAT_WORKER_TOKEN`, `TM26_LOCAL_ONLY`, `TM26_LOCAL_DATA`, `TM26_URL`, `SITE_URL`, `NEXT_PUBLIC_SITE_URL`, `US_LIVE`

## 5. 자료 채우기

한국·미국 스크리너는 프로그램이 켜져 있는 동안 자동으로 수집합니다. 아래 자료는 자동으로 예약되지 않으므로 프로그램을 켜 둔 상태에서 필요할 때 직접 실행하세요.

| 작업 | 내용 | 필요한 값 |
|---|---|---|
| `macro` | 경제지표 | `FRED_API_KEY`, `ECOS_API_KEY` |
| `buffett` | 버핏지수 | `FRED_API_KEY` |
| `corpmap` | 한국 기업 코드 (`financials`보다 먼저) | `DART_KEY` |
| `financials` | 한국 기업 재무 | `DART_KEY` |
| `news` | 뉴스 | 없음 |

macOS:

```sh
.venv/bin/python desktop/run-task.py macro
```

Windows:

```bat
.venv\Scripts\python.exe desktop\run-task.py macro
```

AI 챗봇은 API 키가 필요 없습니다. README의 "AI 챗봇과 비용"을 따라 실행하세요.

## 6. 안 될 때

- **설치가 기존 설정 때문에 멈춤**: 설치 전에 `web/.env.local`을 만든 경우입니다. 이 프로그램을 설치한 적이 없다면 그 파일을 다른 곳으로 옮기고 다시 설치하세요.
- **`JSONDecodeError`**: `web/.env.local`의 값 중 큰따옴표가 빠진 줄이 있습니다.
- **"DART_KEY 가 필요합니다"**: `DART_KEY`가 비어 있습니다.
- **키를 넣었는데 그대로임**: 2번의 방법으로 프로그램을 다시 시작했는지 확인하세요.

`workers/news`의 `industry_brief_doc.py`, `send_cards_once.py`, `single_doc_test.py`는 제작자 컴퓨터의 다른 프로그램에 의존하므로 그대로는 실행되지 않습니다. 원래 있던 텔레그램 방 번호는 `여기에_방번호_입력`으로 바꿔 두었습니다. `industry_brief.py`를 쓰려면 본인 방 번호를 `TM26_BRIEF_CHAT` 환경변수로 지정하세요.

발급 화면과 요금은 각 사이트 사정에 따라 바뀔 수 있습니다. (2026년 12월 23일 작성)
