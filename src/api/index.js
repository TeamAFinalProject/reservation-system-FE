import { sendMockRequest } from "../mocks";
import { memberStore, admissionStore, tabStore } from "./storage";

export { memberStore, queueStore, admissionStore } from "./storage";

// 서버가 실패 응답의 code로 알려주는 오류 종류 (백엔드의 ErrorCode, MemberErrorCode, QueueErrorCode, ReservationErrorCode)
export const ErrorCode = {
    CSRF_FORBIDDEN: "COMMON_403",
    DUPLICATE_SESSION: "MEMBER_401_3",
    ADMISSION_NOT_ADMITTED: "QUEUE_403_1",
    ADMISSION_EXPIRED: "QUEUE_403_2",
    QUEUE_NOT_IN_QUEUE: "QUEUE_404_1",
    QUEUE_ALREADY_RESERVED: "QUEUE_409_2",
    QUEUE_ANOTHER_TAB_ACTIVE: "QUEUE_409_3",
};

// 로그인 세션이 끝났을 때(401) 화면에 알리는 이벤트 이름. App이 듣고 로그인 화면으로 보냅니다.
export const AUTH_EXPIRED_EVENT = "auth-expired";

const DEFAULT_ERROR_MESSAGE = "요청을 처리하지 못했습니다. 다시 시도해주세요.";
const UNAUTHORIZED_STATUS = 401;
const FORBIDDEN_STATUS = 403;
const SAFE_METHODS = ["GET", "HEAD"];
// 401이 와도 "세션 만료"로 보지 않는 요청 (로그인 실패는 화면에서 문구로 보여줍니다)
const AUTH_ENTRY_PATHS = ["/api/auth/login", "/api/auth/csrf", "/api/members"];

// CSRF 토큰은 세션에 묶여 있어서 로그인, 로그아웃으로 세션이 바뀌면 다시 받아야 합니다.
let csrf = null;
// 동시에 나간 요청들이 모두 401을 받아도 첫 번째 응답(가장 구체적인 code)만 화면에 알립니다.
// 예: 다른 기기 로그인으로 끊기면 첫 응답은 MEMBER_401_3, 그 뒤는 COMMON_401입니다.
let hasNotifiedAuthExpired = false;
const resetCsrf = () => {
    csrf = null;
};

// 실제 서버 또는 mock으로 요청을 보내고 { status, body }를 돌려줍니다.
async function transport(path, { method, headers, body }) {
    if (import.meta.env.VITE_USE_MOCK === "true") {
        return sendMockRequest(path, method, body, headers);
    }
    const response = await fetch(`${import.meta.env.VITE_API_BASE_URL || ""}${path}`, {
        method,
        headers,
        // 세션 쿠키를 함께 보내고 받습니다.
        credentials: "include",
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
    // 204(로그아웃 등)나 JSON이 아닌 응답은 빈 객체로 다룹니다.
    const responseBody = await response.json().catch(() => ({}));
    return { status: response.status, body: responseBody };
}

async function getCsrf() {
    if (!csrf) {
        const { status, body } = await transport("/api/auth/csrf", { method: "GET", headers: {} });
        if (status >= 400 || !body?.data?.token) {
            throw Object.assign(new Error(body?.message || DEFAULT_ERROR_MESSAGE), { status });
        }
        csrf = body.data;
    }
    return csrf;
}

// 모든 API 요청이 거치는 함수입니다.
// - 로그인: 세션 쿠키(브라우저가 자동으로 보냄)
// - CSRF: GET이 아닌 요청에 X-CSRF-TOKEN (GET /api/auth/csrf로 받은 값)
// - 탭 ID(withTabId가 true인 요청만): X-Browser-Id. 대기열 API에서만 씁니다.
// - 입장 토큰(requiresAdmission이 true인 요청만): X-Admission-Token
// - 서버 응답은 { success, code, message, data } 형식이며, 성공하면 data만 돌려줍니다.
// - 실패 시 서버의 message를 error.message로, code를 error.code로, HTTP 상태 코드를 error.status로 전달합니다.
async function sendRequest(
    path,
    { method = "GET", body, withTabId = false, requiresAdmission = false } = {},
    isRetry = false,
) {
    const headers = { "Content-Type": "application/json" };
    if (!SAFE_METHODS.includes(method)) {
        const { headerName, token } = await getCsrf();
        headers[headerName] = token;
    }
    if (withTabId) {
        headers["X-Browser-Id"] = tabStore.getTabId();
    }
    if (requiresAdmission) {
        const admission = admissionStore.get();
        if (admission?.admissionToken) {
            headers["X-Admission-Token"] = admission.admissionToken;
        }
    }

    const { status, body: responseBody } = await transport(path, { method, headers, body });
    if (status < 400) {
        return responseBody?.data;
    }

    const error = Object.assign(new Error(responseBody?.message || DEFAULT_ERROR_MESSAGE), {
        status,
        code: responseBody?.code,
    });
    // CSRF 토큰이 세션과 맞지 않으면(세션이 바뀐 경우 등) 한 번만 새로 받아서 다시 보냅니다.
    if (status === FORBIDDEN_STATUS && error.code === ErrorCode.CSRF_FORBIDDEN && !isRetry) {
        resetCsrf();
        return sendRequest(path, { method, body, withTabId, requiresAdmission }, true);
    }
    // 로그인 세션이 끝났으면 저장된 로그인 표시를 지우고 화면에 알립니다.
    if (status === UNAUTHORIZED_STATUS && !AUTH_ENTRY_PATHS.includes(path)) {
        memberStore.clear();
        resetCsrf();
        if (!hasNotifiedAuthExpired) {
            hasNotifiedAuthExpired = true;
            window.dispatchEvent(
                new CustomEvent(AUTH_EXPIRED_EVENT, { detail: { code: error.code } }),
            );
        }
    }
    throw error;
}

// 입장 토큰 오류: 둘 다 403이라 code로 구분합니다.
export const isAdmissionExpiredError = (error) => error?.code === ErrorCode.ADMISSION_EXPIRED;
export const isAdmissionInvalidError = (error) => error?.code === ErrorCode.ADMISSION_NOT_ADMITTED;
// 대기열 진입, 예약 확정: 이미 확정된 예약이 있음 (1인 1예약)
export const isAlreadyReservedError = (error) => error?.code === ErrorCode.QUEUE_ALREADY_RESERVED;
// 대기 상태 조회: 같은 회원이 다른 탭에서 대기를 시작해 이 탭의 대기가 끝남
export const isAnotherTabActiveError = (error) =>
    error?.code === ErrorCode.QUEUE_ANOTHER_TAB_ACTIVE;
// 대기 상태 조회: 서버에 대기 기록이 없거나(만료, 정리됨) 입장 토큰이 만료됨
export const isQueueGoneError = (error) =>
    error?.code === ErrorCode.QUEUE_NOT_IN_QUEUE || error?.code === ErrorCode.ADMISSION_EXPIRED;

export const api = {
    // 인증 (세션 쿠키)
    signup: ({ username, password }) =>
        sendRequest("/api/members", { method: "POST", body: { username, password } }),
    login: async ({ username, password }) => {
        const member = await sendRequest("/api/auth/login", {
            method: "POST",
            body: { username, password },
        });
        // 로그인하면 세션이 바뀌어 CSRF 토큰도 새로 받아야 합니다.
        resetCsrf();
        hasNotifiedAuthExpired = false;
        memberStore.set(member);
        return member;
    },
    logout: async () => {
        try {
            await sendRequest("/api/auth/logout", { method: "POST" });
        } finally {
            resetCsrf();
            memberStore.clear();
        }
    },

    // 대기열 (세션 + 탭 ID로 식별). 진입하면 항상 맨 뒤로 등록됩니다.
    enterQueue: () => sendRequest("/api/queue", { method: "POST", withTabId: true }),
    getQueueStatus: () => sendRequest("/api/queue", { withTabId: true }),
    leaveQueue: () => sendRequest("/api/queue", { method: "DELETE", withTabId: true }),

    // 예약 시간대 (입장 토큰 필요). 목록은 data 안의 키(dates, slots)에 있습니다.
    getAvailableDates: () =>
        sendRequest("/api/slots/dates", { requiresAdmission: true }).then((data) => data.dates),
    getSlotsByDate: (date) =>
        sendRequest(`/api/slots/?date=${date}`, { requiresAdmission: true }).then(
            (data) => data.slots,
        ),

    // 예약
    createReservation: (slotId) =>
        sendRequest("/api/reservations", {
            method: "POST",
            body: { slotId },
            requiresAdmission: true,
        }),
    getMyReservations: () => sendRequest("/api/reservations/me").then((data) => data.reservations),
    cancelReservation: (reservationId) =>
        sendRequest(`/api/reservations/${reservationId}`, { method: "DELETE" }),
};
