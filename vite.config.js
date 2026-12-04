import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import process from "node:process";
import { defineConfig, loadEnv } from "vite";

// 개발 서버에서 /api 요청을 백엔드로 넘깁니다(프록시).
// 브라우저 입장에서는 같은 주소로 요청하는 것이라 세션 쿠키와 CSRF가 CORS 설정 없이 동작합니다.
export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), "");
    return {
        plugins: [react(), tailwindcss()],
        server: {
            proxy: {
                "/api": {
                    target: env.VITE_DEV_PROXY_TARGET || "http://localhost:8080",
                    changeOrigin: true,
                    // 브라우저가 POST 등에 붙이는 Origin(개발 서버 주소)이 백엔드 주소와 달라서
                    // 백엔드가 다른 사이트의 요청(CORS)으로 보고 403을 줍니다. 프록시를 거치면 같은 주소이므로 떼고 넘깁니다.
                    configure: (proxy) => {
                        proxy.on("proxyReq", (proxyRequest) => proxyRequest.removeHeader("origin"));
                    },
                },
            },
        },
    };
});
