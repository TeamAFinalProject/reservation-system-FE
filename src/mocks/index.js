// 백엔드 없이 화면을 확인하기 위한 가짜 서버입니다.
// 응답 형식과 오류 코드는 실제 백엔드({ success, code, message, data })와 같게 맞춥니다.
// 세션 쿠키 대신 localStorage의 mock-session을 씁니다. 같은 브라우저의 탭이 공유하므로 쿠키와 비슷하게 동작합니다.

const MOCK_DELAY_MILLIS = 350;
const MILLIS_PER_SECOND = 1000;
// 입장 토큰 유효 시간(초). 실제 서버 기본값은 5분입니다.
const ADMISSION_TTL_SECONDS = Number(import.meta.env.VITE_ADMISSION_TTL_SECONDS) || 300;

// 대기열 시뮬레이션: 내 앞 8명에서 시작해 3초마다 1명씩 입장
const INITIAL_AHEAD_COUNT = 8;
const ADMISSION_INTERVAL_MILLIS = 3000;

// 예약 시간대: 내일부터 7일, 매일 11시~19시 1시간 단위
const BOOKABLE_DAY_COUNT = 7;
const CLOSED_DAY_INDEX = 3;
const SLOT_START_HOURS = [11, 12, 13, 14, 15, 16, 17, 18];
const CLOSED_SLOT_INDEXES = [2, 5];

const ACCOUNTS_KEY = "mock-accounts";
const SESSION_KEY = "mock-session";
// 회원(username)마다 대기 기록과 입장 기록을 하나씩 둡니다. 대기 기록에는 대기를 시작한 탭 ID를 저장합니다.
const QUEUE_KEY_PREFIX = "mock-queue-";
const ADMISSION_KEY_PREFIX = "mock-admission-";
const RESERVATION_SEQUENCE_KEY = "mock-reservation-seq";
const MEMBER_SEQUENCE_KEY = "mock-member-seq";
// 예약 번호: 이용일(시간대 시작일, YYYYMMDD) + 순번 6자리 (예: 20261201000152). 서버와 같은 규칙입니다.
const RESERVATION_NUMBER_ID_DIGITS = 6;

// 실제 서버의 오류 코드와 문구
const MockError = {
    INVALID_INPUT: [400, "COMMON_400", "입력값이 올바르지 않습니다."],
    UNAUTHORIZED: [401, "COMMON_401", "인증이 필요합니다."],
    NOT_FOUND: [404, "COMMON_404", "요청한 리소스를 찾을 수 없습니다."],
    INVALID_CREDENTIALS: [401, "MEMBER_401_1", "아이디 또는 비밀번호가 올바르지 않습니다."],
    DUPLICATE_USERNAME: [409, "MEMBER_409_1", "이미 존재하는 아이디입니다."],
    NOT_ADMITTED: [403, "QUEUE_403_1", "입장 허가를 받지 않았습니다."],
    TOKEN_EXPIRED: [403, "QUEUE_403_2", "입장 토큰이 만료되었습니다. 다시 대기열에 진입해 주세요."],
    NOT_IN_QUEUE: [404, "QUEUE_404_1", "대기열에 등록되어 있지 않습니다."],
    ALREADY_RESERVED: [409, "QUEUE_409_2", "이미 예약이 완료되었습니다."],
    ANOTHER_TAB_ACTIVE: [409, "QUEUE_409_3", "다른 탭에서 대기 중입니다."],
    SLOT_NOT_FOUND: [404, "RESERVATION_404_1", "존재하지 않는 예약 시간대입니다."],
    SLOT_CLOSED: [409, "RESERVATION_409_1", "해당 시간대의 예약이 마감되었습니다."],
    RESERVATION_NOT_FOUND: [404, "RESERVATION_404_2", "존재하지 않는 예약입니다."],
    ALREADY_CANCELLED: [409, "RESERVATION_409_2", "이미 취소된 예약입니다."],
};

class MockHttpError extends Error {
    constructor([status, code, message]) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

function readStorage(key, fallbackValue) {
    try {
        return JSON.parse(localStorage.getItem(key)) ?? fallbackValue;
    } catch (error) {
        console.warn(`mock 저장값(${key})을 읽지 못해 기본값을 사용합니다.`, error);
        return fallbackValue;
    }
}

const saveStorage = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const padTwoDigits = (number) => String(number).padStart(2, "0");
const formatLocalDate = (date) =>
    `${date.getFullYear()}-${padTwoDigits(date.getMonth() + 1)}-${padTwoDigits(date.getDate())}`;

// 일시 형식(LocalDateTime, 시간대 없음): "YYYY-MM-DDTHH:mm:ss"
function formatLocalDateTime(date) {
    const time = [date.getHours(), date.getMinutes(), date.getSeconds()]
        .map(padTwoDigits)
        .join(":");
    return `${formatLocalDate(date)}T${time}`;
}

const createReservationNumber = (slot, reservationId) =>
    `${slot.startAt.slice(0, 10).replaceAll("-", "")}${String(reservationId).padStart(RESERVATION_NUMBER_ID_DIGITS, "0")}`;

function createMockDates() {
    return Array.from({ length: BOOKABLE_DAY_COUNT }, (_, dayIndex) => {
        const date = new Date();
        date.setDate(date.getDate() + dayIndex + 1);
        return { date: formatLocalDate(date), isAvailable: dayIndex !== CLOSED_DAY_INDEX };
    });
}

function createMockSlots(date) {
    const isDayOpen = createMockDates().find((day) => day.date === date)?.isAvailable ?? false;
    return SLOT_START_HOURS.map((startHour, slotIndex) => ({
        slotId: Number(`${date.replaceAll("-", "")}${padTwoDigits(startHour)}`),
        startAt: `${date}T${padTwoDigits(startHour)}:00:00`,
        endAt: `${date}T${padTwoDigits(startHour + 1)}:00:00`,
        isAvailable: isDayOpen && !CLOSED_SLOT_INDEXES.includes(slotIndex),
    }));
}

// slotId는 "YYYYMMDDHH" 형식의 숫자입니다.
function findSlotById(slotId) {
    const digits = String(slotId);
    const date = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
    return createMockSlots(date).find((slot) => slot.slotId === Number(slotId));
}

const hasConfirmedReservation = (reservations) =>
    reservations.some((reservation) => reservation.status === "CONFIRMED");

// 입장 토큰 검사 (서버의 AdmissionTokenVerifier와 같은 규칙):
// 없거나, 발급되지 않았거나, 다른 회원의 토큰이면 QUEUE_403_1, 본인 토큰인데 시간이 지났으면 QUEUE_403_2
function verifyAdmissionToken(headers, username) {
    const admissionRecord = readStorage(`${ADMISSION_KEY_PREFIX}${username}`, null);
    if (!headers["X-Admission-Token"] || admissionRecord?.token !== headers["X-Admission-Token"]) {
        throw new MockHttpError(MockError.NOT_ADMITTED);
    }
    if (Date.now() >= admissionRecord.expiresAtMillis) {
        throw new MockHttpError(MockError.TOKEN_EXPIRED);
    }
}

// 대기 상태 조회 (서버의 판정 순서와 같게): 기록 없음 → 다른 탭 → 대기 중 → 입장(또는 만료)
function getQueueStatus(username, tabId) {
    const queueKey = `${QUEUE_KEY_PREFIX}${username}`;
    const queueEntry = readStorage(queueKey, null);
    if (!queueEntry) {
        throw new MockHttpError(MockError.NOT_IN_QUEUE);
    }
    if (queueEntry.tabId !== tabId) {
        throw new MockHttpError(MockError.ANOTHER_TAB_ACTIVE);
    }
    const elapsedMillis = Date.now() - queueEntry.enteredAtMillis;
    const aheadCount = Math.max(
        0,
        INITIAL_AHEAD_COUNT - Math.floor(elapsedMillis / ADMISSION_INTERVAL_MILLIS),
    );
    if (aheadCount > 0) {
        return { aheadCount, canEnter: false, admissionToken: null, admissionExpiresAt: null };
    }
    const admissionKey = `${ADMISSION_KEY_PREFIX}${username}`;
    let admissionRecord = readStorage(admissionKey, null);
    if (!admissionRecord) {
        const expiresAtMillis = Date.now() + ADMISSION_TTL_SECONDS * MILLIS_PER_SECOND;
        admissionRecord = { token: crypto.randomUUID(), expiresAtMillis };
        saveStorage(admissionKey, admissionRecord);
    }
    if (Date.now() >= admissionRecord.expiresAtMillis) {
        throw new MockHttpError(MockError.TOKEN_EXPIRED);
    }
    return {
        aheadCount: 0,
        canEnter: true,
        admissionToken: admissionRecord.token,
        // 서버처럼 UTC 시각(Instant)으로 줍니다.
        admissionExpiresAt: new Date(admissionRecord.expiresAtMillis).toISOString(),
    };
}

// 요청을 처리하고 { status, data }를 돌려줍니다. 실패하면 MockHttpError를 던집니다.
function handleMockRequest(path, method, body, headers) {
    // 인증
    if (path === "/api/auth/csrf") {
        return { status: 200, data: { headerName: "X-CSRF-TOKEN", token: "mock-csrf-token" } };
    }
    if (path === "/api/members" && method === "POST") {
        const accounts = readStorage(ACCOUNTS_KEY, {});
        if (accounts[body.username]) {
            throw new MockHttpError(MockError.DUPLICATE_USERNAME);
        }
        const memberId = readStorage(MEMBER_SEQUENCE_KEY, 0) + 1;
        saveStorage(MEMBER_SEQUENCE_KEY, memberId);
        accounts[body.username] = { memberId, password: body.password };
        saveStorage(ACCOUNTS_KEY, accounts);
        return { status: 201, data: { memberId, username: body.username } };
    }
    if (path === "/api/auth/login" && method === "POST") {
        const accounts = readStorage(ACCOUNTS_KEY, {});
        let account = accounts[body.username];
        // mock에서는 처음 보는 아이디로 로그인하면 바로 가입시켜 체험할 수 있게 합니다.
        if (!account) {
            const memberId = readStorage(MEMBER_SEQUENCE_KEY, 0) + 1;
            saveStorage(MEMBER_SEQUENCE_KEY, memberId);
            account = { memberId, password: body.password };
            accounts[body.username] = account;
            saveStorage(ACCOUNTS_KEY, accounts);
        }
        if (account.password !== body.password) {
            throw new MockHttpError(MockError.INVALID_CREDENTIALS);
        }
        saveStorage(SESSION_KEY, body.username);
        return { status: 200, data: { memberId: account.memberId, username: body.username } };
    }

    const username = readStorage(SESSION_KEY, null);
    if (!username) {
        throw new MockHttpError(MockError.UNAUTHORIZED);
    }
    if (path === "/api/auth/logout" && method === "POST") {
        localStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(`${QUEUE_KEY_PREFIX}${username}`);
        localStorage.removeItem(`${ADMISSION_KEY_PREFIX}${username}`);
        return { status: 204, data: null };
    }

    const reservationsKey = `mock-reservations-${username}`;
    const queueKey = `${QUEUE_KEY_PREFIX}${username}`;
    const admissionKey = `${ADMISSION_KEY_PREFIX}${username}`;

    // 대기열 (세션 + 탭 ID)
    if (path === "/api/queue") {
        const tabId = headers["X-Browser-Id"];
        if (!tabId) {
            throw new MockHttpError(MockError.INVALID_INPUT);
        }
        if (method === "POST") {
            // 1인 1예약: 확정된 예약이 있으면 대기열에 들어갈 수 없습니다.
            if (hasConfirmedReservation(readStorage(reservationsKey, []))) {
                throw new MockHttpError(MockError.ALREADY_RESERVED);
            }
            // 항상 기존 순번과 입장 토큰을 버리고 맨 뒤로 다시 등록합니다. 다른 탭의 대기는 이 탭으로 넘어옵니다.
            localStorage.removeItem(admissionKey);
            saveStorage(queueKey, { enteredAtMillis: Date.now(), tabId });
            return { status: 200, data: getQueueStatus(username, tabId) };
        }
        if (method === "GET") {
            return { status: 200, data: getQueueStatus(username, tabId) };
        }
        if (method === "DELETE") {
            const queueEntry = readStorage(queueKey, null);
            if (!queueEntry) {
                throw new MockHttpError(MockError.NOT_IN_QUEUE);
            }
            if (queueEntry.tabId !== tabId) {
                throw new MockHttpError(MockError.ANOTHER_TAB_ACTIVE);
            }
            localStorage.removeItem(queueKey);
            localStorage.removeItem(admissionKey);
            return { status: 200, data: null };
        }
    }

    // 예약 시간대와 예약 확정은 입장 토큰이 필요합니다.
    const isCreatingReservation = path === "/api/reservations" && method === "POST";
    if (path.startsWith("/api/slots") || isCreatingReservation) {
        verifyAdmissionToken(headers, username);
    }

    if (path === "/api/slots/dates") {
        return { status: 200, data: { dates: createMockDates() } };
    }
    if (path.startsWith("/api/slots/")) {
        const date = new URLSearchParams(path.split("?")[1]).get("date");
        return { status: 200, data: { slots: createMockSlots(date) } };
    }

    // 예약
    if (path === "/api/reservations/me") {
        return { status: 200, data: { reservations: readStorage(reservationsKey, []) } };
    }
    if (isCreatingReservation) {
        const reservations = readStorage(reservationsKey, []);
        const slot = findSlotById(body.slotId);
        if (!slot) {
            throw new MockHttpError(MockError.SLOT_NOT_FOUND);
        }
        if (hasConfirmedReservation(reservations)) {
            throw new MockHttpError(MockError.ALREADY_RESERVED);
        }
        if (!slot.isAvailable) {
            throw new MockHttpError(MockError.SLOT_CLOSED);
        }
        const reservationId = readStorage(RESERVATION_SEQUENCE_KEY, 0) + 1;
        const reservation = {
            reservationId,
            reservationNumber: createReservationNumber(slot, reservationId),
            status: "CONFIRMED",
            startAt: slot.startAt,
            endAt: slot.endAt,
        };
        saveStorage(RESERVATION_SEQUENCE_KEY, reservationId);
        // 예약을 확정하면 입장 자리를 반납하고 대기 기록도 정리됩니다.
        localStorage.removeItem(admissionKey);
        localStorage.removeItem(queueKey);
        saveStorage(reservationsKey, [{ ...reservation, cancelledAt: null }, ...reservations]);
        return { status: 201, data: reservation };
    }
    const cancelPathMatch = path.match(/^\/api\/reservations\/(\d+)$/);
    if (cancelPathMatch && method === "DELETE") {
        const reservationId = Number(cancelPathMatch[1]);
        const reservations = readStorage(reservationsKey, []);
        const targetReservation = reservations.find(
            (reservation) => reservation.reservationId === reservationId,
        );
        if (!targetReservation) {
            throw new MockHttpError(MockError.RESERVATION_NOT_FOUND);
        }
        if (targetReservation.status === "CANCELLED") {
            throw new MockHttpError(MockError.ALREADY_CANCELLED);
        }
        const cancelledReservation = {
            ...targetReservation,
            status: "CANCELLED",
            cancelledAt: formatLocalDateTime(new Date()),
        };
        saveStorage(
            reservationsKey,
            reservations.map((reservation) =>
                reservation.reservationId === reservationId ? cancelledReservation : reservation,
            ),
        );
        const { reservationNumber, status, cancelledAt } = cancelledReservation;
        return { status: 200, data: { reservationId, reservationNumber, status, cancelledAt } };
    }

    throw new MockHttpError(MockError.NOT_FOUND);
}

// 실제 서버 응답처럼 { status, body: { success, code, message, data } }를 돌려줍니다.
export async function sendMockRequest(path, method, body = {}, headers = {}) {
    await new Promise((resolve) => setTimeout(resolve, MOCK_DELAY_MILLIS));
    try {
        const { status, data } = handleMockRequest(path, method, body, headers);
        return {
            status,
            body: { success: true, code: "COMMON_SUCCESS", message: "요청에 성공했습니다.", data },
        };
    } catch (error) {
        if (!(error instanceof MockHttpError)) {
            throw error;
        }
        return {
            status: error.status,
            body: { success: false, code: error.code, message: error.message, data: null },
        };
    }
}
