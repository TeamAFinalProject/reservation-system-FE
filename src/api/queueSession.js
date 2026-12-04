import { api } from "./index";
import { queueStore } from "./storage";
import { announceQueueStarted } from "./tabChannel";

// 대기실 페이지와 서버 대기열 등록을 1:1로 묶는 모듈입니다.
// - 대기실에 들어오면 POST /api/queue로 등록합니다. 서버는 항상 기존 순서를 버리고 맨 뒤로 등록합니다.
// - 등록에 성공한 뒤에만 같은 브라우저의 다른 탭에 알립니다. 등록이 실패하면 기존 탭의 대기는 그대로 둡니다.
// - 대기실을 벗어나면 DELETE /api/queue로 이탈합니다. 입장했거나 다른 탭으로 대기가 넘어간 경우는 제외합니다.
// - 이탈 요청이 끝나기 전에 다시 등록하면, 늦게 처리된 이탈이 새 등록을 지울 수 있습니다.
//   그래서 등록은 진행 중인 이탈 요청이 끝난 뒤에 보냅니다.
// 이탈 요청은 한 틱 늦게 보냅니다. React StrictMode가 effect를 "실행, 정리, 재실행"할 때
// 같은 세션을 재사용해서 등록/이탈 요청이 중복으로 나가지 않게 하기 위함입니다.
let currentSession = null;
// 진행 중인 이탈 요청. 실패해도 등록을 막지 않도록 항상 성공으로 끝나는 Promise입니다.
let pendingLeave = Promise.resolve();

// attemptKey: 화면에서 "다시 대기"할 때마다 바뀌는 값. 같은 시도일 때만 세션을 재사용합니다.
export function enterQueueSession({ attemptKey = 0 } = {}) {
    const canReuse =
        currentSession?.leaveTimerId &&
        !currentSession.failed &&
        currentSession.attemptKey === attemptKey;
    if (canReuse) {
        clearTimeout(currentSession.leaveTimerId);
        currentSession.leaveTimerId = null;
        return currentSession;
    }
    if (currentSession?.leaveTimerId) {
        // 이전 시도의 세션은 이탈 요청 없이 정리합니다. 바로 새로 등록하면 서버에서 맨 뒤로 재배치됩니다.
        clearTimeout(currentSession.leaveTimerId);
    }

    const session = {
        attemptKey,
        leaveTimerId: null,
        admitted: false,
        handedOver: false,
        failed: false,
    };
    session.enterPromise = pendingLeave
        .then(() => api.enterQueue())
        .then(
            (queueStatus) => {
                queueStore.set({ enteredAtMillis: Date.now() });
                // 서버에서 대기가 이 탭으로 넘어왔으므로 기존 탭에 대기를 끝내라고 알립니다.
                announceQueueStarted();
                return queueStatus;
            },
            (error) => {
                session.failed = true;
                throw error;
            },
        );
    currentSession = session;
    return session;
}

export function exitQueueSession(session) {
    session.leaveTimerId = setTimeout(() => {
        if (currentSession === session) {
            currentSession = null;
        }
        // 입장했으면 입장 권한을 지키기 위해, 다른 탭이 대기를 가져갔으면 그쪽 대기를 지우지 않기 위해 이탈 요청을 보내지 않습니다.
        if (session.admitted || session.handedOver) {
            return;
        }
        queueStore.clear();
        if (session.failed) {
            return;
        }
        pendingLeave = session.enterPromise
            .then(() => api.leaveQueue())
            .catch((error) => {
                // 이미 만료된 대기열 등 이탈 실패는 화면 동작에 영향이 없어 기록만 남깁니다.
                console.warn("대기열 이탈 요청에 실패했습니다.", error);
            });
    }, 0);
}
