import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 백엔드(FastAPI, localhost:8000) 프록시 — CORS 회피용.
  // 클라이언트는 상대경로 /api/... 만 호출한다.
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        // localhost는 Node에서 IPv6(::1)로 해석될 수 있어 IPv4로 고정 (uvicorn은 127.0.0.1 바인딩)
        destination: "http://127.0.0.1:8000/api/:path*",
      },
    ];
  },
};

export default nextConfig;
