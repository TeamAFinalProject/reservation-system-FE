// 같은 브라우저의 탭끼리 "대기를 시작했다"는 신호를 주고받습니다.
// 서버도 탭 ID(X-Browser-Id)로 대기를 하나만 유지하지만(다음 상태 조회에서 QUEUE_409_3),
// 이 신호로 기존 탭이 조회 주기를 기다리지 않고 바로 안내를 띄울 수 있습니다.
const CHANNEL_NAME = "queue-tabs";
const QUEUE_STARTED = "QUEUE_STARTED";
const TAB_ID = crypto.randomUUID();

const isChannelSupported = () => typeof BroadcastChannel !== "undefined";

export function announceQueueStarted() {
    if (!isChannelSupported()) {
        return;
    }
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.postMessage({ type: QUEUE_STARTED, tabId: TAB_ID });
    channel.close();
}

// 같은 브라우저의 다른 탭이 대기를 시작하면 onOtherTabStarted를 호출합니다. 구독 해제 함수를 반환합니다.
export function subscribeOtherTabQueueStarted(onOtherTabStarted) {
    if (!isChannelSupported()) {
        return () => {};
    }
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event) => {
        const message = event.data;
        if (message?.type === QUEUE_STARTED && message?.tabId !== TAB_ID) {
            onOtherTabStarted();
        }
    };
    return () => channel.close();
}
