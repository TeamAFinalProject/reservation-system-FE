# popupday (reservation-fe)

대기열 기반 팝업스토어 예약 서비스의 프론트엔드입니다. 예약 오픈 시점에 몰리는 사용자를 대기실에 세우고, 차례가 된 사용자만 입장 토큰을 받아 예약 API에 접근합니다.

[popupday 예약 사이트 바로가기](https://d1bocbc1l12vyx.cloudfront.net/)

- Vite + React 19 (JavaScript), React Router 7, Tailwind 4 (스타일은 대부분 `src/index.css`)
- 이벤트는 하나입니다. ERD에 이벤트 테이블이 없으므로 이벤트 안내 정보는 `src/event.js`에 고정값으로 둡니다.

## 실행

Node.js 20.19 이상(또는 22.12 이상)이 필요합니다.

```bash
git clone https://github.com/TeamAFinalProject/reservation-system-FE.git
cd reservation-system-FE
npm install
cp .env.example .env
npm run dev        # http://localhost:5173
npm run build
npm run lint
npm run format        # Prettier로 전체 정리 (쌍따옴표, 4칸 들여쓰기)
npm run format:check  # 정리가 필요한 파일 확인
```

백엔드 연동 규칙(API 호출, 헤더, 오류 처리, 서버 정책)은 `CLAUDE.md`에 정리되어 있습니다. 커밋, 브랜치, PR 규칙은 팀 협업 컨벤션을 따릅니다.

```dotenv
VITE_USE_MOCK=true                           # true: src/mocks가 응답, false: 실제 서버로 요청
VITE_API_BASE_URL=                           # 비우면 같은 주소의 /api/... 로 요청
VITE_DEV_PROXY_TARGET=http://localhost:8080  # 개발 서버가 /api 요청을 넘길 백엔드 주소
VITE_ADMISSION_TTL_SECONDS=300               # mock의 입장 토큰 유효 시간
```

### 로컬 백엔드에 붙여서 실행

1. 백엔드를 `local` 프로필로 실행합니다 (PostgreSQL, Valkey 필요. 백엔드 README 참고).
2. `.env`에서 `VITE_USE_MOCK=false`, `VITE_API_BASE_URL=`(비움)으로 두고 `npm run dev`를 실행합니다.
3. 개발 서버가 `/api` 요청을 `VITE_DEV_PROXY_TARGET`으로 넘깁니다. 브라우저 입장에서는 같은 주소라 세션 쿠키와 CSRF가 백엔드 CORS 설정 없이 동작합니다.

### 배포

- SPA 경로(`/queue`, `/reservation` 등)로 바로 접근하거나 새로고침해도 `index.html`이 응답되도록 설정해야 합니다. 이 설정은 화면 경로에만 적용하고 `/api/*`에는 적용하지 않습니다.
    - CloudFront의 에러 응답 설정(403/404를 `/index.html`로)은 배포 전체에 적용되어 백엔드의 403, 404까지 `index.html`(200)로 바뀝니다. 그러면 프론트가 오류 응답을 받지 못해 만료, 로그인 이동 같은 안내를 보여줄 수 없으므로 쓰지 않습니다.
    - 대신 화면을 내려주는 기본 동작(default behavior)에만 CloudFront Function을 연결해, 확장자가 없는 경로를 `/index.html`로 바꿉니다. `/api/*` 동작에는 연결하지 않습니다.
- 로그인은 세션 쿠키 방식이라 프론트와 API를 같은 CloudFront 도메인에서 경로(`/api/*`)로 나누는 것을 전제로 합니다. 도메인이 다르면 백엔드 `CORS_ALLOWED_ORIGINS`에 프론트 주소를 넣어야 하고, 쿠키의 SameSite 설정도 다시 봐야 합니다.

## 화면 흐름

```
/login, /signup
/                     이벤트 안내 → [예약하기]
/queue                대기실 (헤더 없음). 진입 시 대기열 등록, 3초마다 내 앞 대기 인원 조회
/reservation          날짜 → 시간대 선택 → 확정. 상단에 입장 권한 남은 시간, 시간대는 예약 가능/마감만 표시
/reservation/complete 예약 완료
/my                   내 예약 조회, 취소
```

- 대기실에 들어올 때마다(새로고침, 새 탭, "다시 대기" 모두) 서버가 **기존 순번을 버리고 맨 뒤로 다시 등록**합니다. 대기 중 새로고침을 시도하면 브라우저 확인창이 먼저 뜹니다.
- 로그인, 예약 확정, 예약 취소 버튼은 요청 중 연속 클릭을 막습니다.
- **1인 1예약:** 예약 1건에는 시간대 1개, 1명만 담을 수 있고(인원 선택 없음), 확정된 예약이 있으면 다른 시간대도 예약할 수 없습니다. 서버가 대기열 진입에서 `QUEUE_409_2`로 막으면 "이미 확정된 예약이 있어요"를 보여줍니다. 예약 화면에서도 내 예약을 한 번 더 확인합니다. 이벤트 화면에서 미리 확인하지 않는 이유는 예약 오픈 시점에 대기열을 거치지 않은 조회 요청이 몰리지 않게 하기 위해서입니다.
- 대기 취소 버튼이나 뒤로가기로 대기실을 벗어나면 `DELETE /api/queue`로 대기열에서 빠집니다.
- 입장 권한이 끝나면 "대기열 다시 등록" 화면이 나옵니다. 타이머가 0이 되거나 서버가 `QUEUE_403_2`를 주면 "입장 시간이 만료되었어요", `QUEUE_403_1`을 주면 "입장 권한이 종료되었어요. 다른 탭에서 대기를 다시 시작했거나 입장 권한이 회수되었어요."를 보여줍니다.
- 유효한 입장 권한이 있는 상태에서 예약하기를 누르면 대기실을 건너뛰고 예약 화면으로 갑니다.
- **대기는 한 탭에서만:** 같은 회원이 다른 탭에서 대기를 시작하면 기존 탭은 "다른 탭에서 대기를 시작했어요"로 종료됩니다. 같은 브라우저의 탭은 `BroadcastChannel` 신호로 바로 알고, 신호가 없어도 다음 상태 조회에서 서버가 `QUEUE_409_3`을 줍니다. 예약 화면에 있던 탭은 서버가 입장 토큰을 회수하므로 `QUEUE_403_1` 화면이 나옵니다.
- **로그인은 한 곳에서만:** 다른 브라우저나 기기에서 같은 아이디로 로그인하면 기존 쪽은 로그아웃됩니다. 기존 쪽은 다음 요청에서 401을 받고 "다른 기기에서 로그인되어 로그아웃되었어요"와 함께 로그인 화면으로 이동합니다.

## 폴더

- `src/pages`: Auth(로그인/회원가입), Event(이벤트 안내), Waiting(대기실), Reservation(예약, 완료), My(내 예약)
- `src/api/index.js`: 모든 API 호출. 공통 `sendRequest()`가 CSRF, 탭 ID, 입장 토큰 헤더, 응답의 `data` 꺼내기, 에러 처리, mock 분기를 담당
- `src/api/storage.js`: 로그인 표시, 탭 ID, 대기 기록, 입장 권한 저장
- `src/api/queueSession.js`: 대기실 진입/이탈과 서버 대기열 등록/삭제를 1:1로 묶음
- `src/api/tabChannel.js`: 같은 브라우저의 다른 탭에 "대기 시작" 신호를 보내고 받음
- `src/mocks/index.js`: 백엔드 없이 동작하는 가짜 서버 (실제 서버와 같은 응답 형식, 오류 코드)
- `src/event.js`: 이벤트 안내 정보 (제목, 기간, 장소 등)
- `src/hooks`: useResource(비동기 조회 상태), useCountdown(타이머), format(날짜, 시간 표시)
- `src/components/UI.jsx`: Logo, ResourceStatus(로딩/에러/빈 상태), Modal

## 저장소

| 저장소         | 키                 | 내용                                                               |
| -------------- | ------------------ | ------------------------------------------------------------------ |
| 쿠키           | `ASBG_SESSION`     | 로그인 세션 (서버가 발급, HttpOnly라 프론트에서 읽지 않음)         |
| localStorage   | `member`           | 로그인한 회원 `{ memberId, username }` (화면 표시용, 401이면 지움) |
| sessionStorage | `tab-id`           | 탭 ID (대기열 API의 `X-Browser-Id`)                                |
| sessionStorage | `queue-entry`      | 대기 기록 (새로고침 감지용)                                        |
| sessionStorage | `admission`        | 입장 토큰과 만료 시각                                              |
| sessionStorage | `last-reservation` | 방금 완료한 예약 (완료 화면 새로고침용)                            |

## API 계약

공통

- 모든 응답은 `{ success, code, message, data }` 형식입니다. 프론트는 `sendRequest()`에서 `data`만 꺼내 쓰고, 실패하면 `message`를 화면에 보여주고 `code`로 분기합니다.
- 목록은 `data` 안의 키에 배열로 옵니다 (`dates`, `slots`, `reservations`). 각 `api` 함수가 배열만 꺼내서 화면에 넘깁니다.
- 필드 이름은 camelCase입니다. 날짜는 `YYYY-MM-DD`, 일시는 시간대 없는 `YYYY-MM-DDTHH:mm:ss`(한국 시간)입니다. 입장 만료 시각 `admissionExpiresAt`만 UTC(`2026-11-30T05:05:00Z`)입니다.
- 아래 표에 없는 필드는 응답에 있어도 프론트가 무시합니다.

로그인과 헤더

- 로그인하면 서버가 세션 쿠키(`ASBG_SESSION`)를 줍니다. 모든 요청은 `credentials: "include"`로 쿠키를 함께 보냅니다.
- GET이 아닌 요청(POST, DELETE)에는 CSRF 토큰이 필요합니다. `GET /api/auth/csrf`로 `{ headerName, token }`을 받아 `X-CSRF-TOKEN` 헤더로 보냅니다. 토큰은 세션에 묶여 있어 로그인, 로그아웃 뒤에는 새로 받고, `COMMON_403`을 받으면 한 번 새로 받아 다시 보냅니다.

| 헤더                                  | 보내는 요청                                     |
| ------------------------------------- | ----------------------------------------------- |
| `X-CSRF-TOKEN: <token>`               | GET이 아닌 모든 요청                            |
| `X-Browser-Id: <tabId>`               | 대기열 진입, 상태 조회, 취소 (탭마다 만든 UUID) |
| `X-Admission-Token: <admissionToken>` | 날짜 조회, 시간대 조회, 예약 확정               |

| API                                        | 요청                                                                             | 응답 `data`                                                 |
| ------------------------------------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| GET `/api/auth/csrf`                       | 없음                                                                             | `{ headerName, token }`                                     |
| POST `/api/members` (회원가입)             | `{ username, password }` (아이디 영문, 숫자, `_` 4~50자, 비밀번호 최대 72바이트) | `{ memberId, username }` (201)                              |
| POST `/api/auth/login`                     | `{ username, password }`                                                         | `{ memberId, username }` + 세션 쿠키                        |
| POST `/api/auth/logout`                    | 없음                                                                             | 없음 (204)                                                  |
| POST `/api/queue`                          | 없음 (항상 맨 뒤로 등록)                                                         | 대기 상태 (아래)                                            |
| GET `/api/queue`                           | 없음 (3초마다 호출, 하트비트 역할)                                               | 대기 상태 (아래)                                            |
| DELETE `/api/queue`                        | 없음                                                                             | `null`                                                      |
| GET `/api/slots/dates`                     | 없음                                                                             | `{ dates: [{ date, isAvailable }] }`                        |
| GET `/api/slots/?date=YYYY-MM-DD`          | 없음                                                                             | `{ slots: [{ slotId, startAt, endAt, isAvailable }] }`      |
| POST `/api/reservations`                   | `{ slotId }`                                                                     | 예약 (아래, 201)                                            |
| GET `/api/reservations/me`                 | 없음                                                                             | `{ reservations: [예약] }`                                  |
| DELETE `/api/reservations/{reservationId}` | 없음                                                                             | `{ reservationId, reservationNumber, status, cancelledAt }` |

대기 상태

```json
{
    "aheadCount": 5,
    "canEnter": false,
    "admissionToken": null,
    "admissionExpiresAt": null
}
```

- `aheadCount`: 내 앞 남은 인원
- `canEnter`가 true일 때 `admissionToken`, `admissionExpiresAt`(UTC)을 함께 줍니다. 입장 토큰은 기본 5분 동안 유효합니다.
- 상태 조회가 5분 넘게 없으면 서버가 대기 기록을 정리합니다.

예약

```json
{
    "reservationId": 152,
    "reservationNumber": "20261201000152",
    "status": "CONFIRMED",
    "startAt": "2026-12-01T10:00:00",
    "endAt": "2026-12-01T11:00:00",
    "cancelledAt": null
}
```

- 화면에는 `reservationNumber`(이용일 + 순번 6자리)를 예약 번호로 표시합니다.
- `cancelledAt`은 내 예약 조회에만 있고, 취소한 예약에만 값이 있습니다.

프론트가 분기하는 실패 응답

| 요청                         | 응답 `code`                          | 프론트 동작                                                                               |
| ---------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------- |
| 로그인, 회원가입을 뺀 요청   | 401 (`MEMBER_401_3` 포함)            | 로그인 표시를 지우고 로그인 화면으로 이동. `MEMBER_401_3`이면 "다른 기기에서 로그인" 안내 |
| GET이 아닌 요청              | 403 `COMMON_403`                     | CSRF 토큰을 새로 받아 한 번 다시 보냄                                                     |
| POST `/api/queue`            | 409 `QUEUE_409_2`                    | "이미 확정된 예약이 있어요"                                                               |
| GET `/api/queue`             | 409 `QUEUE_409_3`                    | "다른 탭에서 대기를 시작했어요"로 종료                                                    |
| GET `/api/queue`             | 404 `QUEUE_404_1`, 403 `QUEUE_403_2` | "대기 정보가 만료되었어요"                                                                |
| 날짜, 시간대 조회, 예약 확정 | 403 `QUEUE_403_2`                    | "입장 시간이 만료되었어요"                                                                |
| 날짜, 시간대 조회, 예약 확정 | 403 `QUEUE_403_1`                    | "입장 권한이 종료되었어요"                                                                |
| POST `/api/reservations`     | 409 `QUEUE_409_2`                    | 내 예약을 다시 불러와 "이미 확정된 예약이 있어요"                                         |
| POST `/api/reservations`     | 404, 409 (`RESERVATION_...`)         | 서버 문구를 보여주고 시간대 목록을 다시 조회                                              |
| 그 외                        | 모든 실패                            | 서버 `message`를 그대로 표시                                                              |

## 백엔드 참고

1. 예약 확정은 DB에 `reservation_number_seq` 시퀀스와 `uk_reservation_confirmed_member` 인덱스가 있어야 동작합니다. `ddl-auto`로는 만들어지지 않으므로 로컬 DB에도 직접 만들어야 합니다 (백엔드 README의 DB 객체 안내 참고).
1. 대기열 스케줄러(`QUEUE_SCHEDULER_ENABLED`)가 꺼져 있으면 아무도 입장 토큰을 받지 못합니다.

## mock 동작

- 처음 쓰는 아이디(영문, 숫자, `_` 4자 이상)와 8자 이상 비밀번호로 로그인하면 바로 가입되어 체험할 수 있습니다. 회원가입한 아이디는 그 비밀번호로만 로그인됩니다.
- 세션 쿠키 대신 localStorage의 `mock-session`을 씁니다. 같은 브라우저의 탭이 공유하므로 쿠키처럼 동작합니다.
- 대기열은 내 앞 8명에서 시작해 3초마다 1명씩 줄어 약 24초 후 입장합니다.
- 내일부터 7일 중 4번째 날은 전체 마감, 매일 13시와 16시 시간대는 마감입니다.
- 입장 권한을 빨리 만료시켜 보려면 `.env`에 `VITE_ADMISSION_TTL_SECONDS=30`을 설정하세요.
- 실패 응답은 실제 서버와 같은 `code`와 문구를 줍니다.
