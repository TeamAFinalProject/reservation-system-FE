// 브라우저 저장소 헬퍼.
// - 로그인 상태는 서버의 세션 쿠키(ASBG_SESSION)가 기준입니다. memberStore는 화면에서 "로그인했는지"를 빠르게 알기 위한 표시일 뿐이고,
//   서버가 401을 주면 지웁니다.
// - 대기열과 입장 권한은 탭 단위(sessionStorage)로 관리합니다. 새로고침해도 sessionStorage는 남아 있으므로
//   "이전 대기 기록"으로 새로고침을 감지할 수 있습니다.

const MEMBER_KEY = "member";
const QUEUE_ENTRY_KEY = "queue-entry";
const ADMISSION_KEY = "admission";
const TAB_ID_KEY = "tab-id";

function readJson(storage, key) {
    try {
        return JSON.parse(storage.getItem(key));
    } catch (error) {
        console.warn(`저장된 값(${key})을 읽지 못해 무시합니다.`, error);
        return null;
    }
}

export const queueStore = {
    get: () => readJson(sessionStorage, QUEUE_ENTRY_KEY),
    set: (queueEntry) => sessionStorage.setItem(QUEUE_ENTRY_KEY, JSON.stringify(queueEntry)),
    clear: () => sessionStorage.removeItem(QUEUE_ENTRY_KEY),
};

export const admissionStore = {
    get: () => readJson(sessionStorage, ADMISSION_KEY),
    set: (admission) => sessionStorage.setItem(ADMISSION_KEY, JSON.stringify(admission)),
    clear: () => sessionStorage.removeItem(ADMISSION_KEY),
    // 대기열 상태 응답의 admissionExpiresAt(UTC, 예: 2026-11-30T05:05:00Z)을 ms로 바꿉니다.
    getExpiresAtMillis: (queueStatus) => Date.parse(queueStatus.admissionExpiresAt),
    isValid: (admission) =>
        Boolean(admission?.admissionToken) && admission.expiresAtMillis > Date.now(),
};

// 탭 ID: 대기열 API의 X-Browser-Id 헤더 값입니다. 서버는 "탭별 UUID"로 받아서
// 같은 회원이 다른 탭에서 대기를 시작하면 기존 탭의 대기를 끝냅니다(QUEUE_409_3).
export const tabStore = {
    getTabId: () => {
        let tabId = sessionStorage.getItem(TAB_ID_KEY);
        if (!tabId) {
            tabId = crypto.randomUUID();
            sessionStorage.setItem(TAB_ID_KEY, tabId);
        }
        return tabId;
    },
};

// 로그인한 회원 정보({ memberId, username }). 실제 로그인 여부는 세션 쿠키로 서버가 판단합니다.
export const memberStore = {
    get: () => readJson(localStorage, MEMBER_KEY),
    set: (member) => localStorage.setItem(MEMBER_KEY, JSON.stringify(member)),
    clear: () => {
        localStorage.removeItem(MEMBER_KEY);
        queueStore.clear();
        admissionStore.clear();
    },
};
