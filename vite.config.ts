import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import cesium from 'vite-plugin-cesium';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // 공개판(Vercel, --mode public) 은 /app/ 아래(첫 화면 '/' 은 가입 안내 — public-site/landing), 제목·설명도 CCTV 지도용으로
  const isPublic = mode === 'public';
  const publicHtml = {
    name: 'public-html',
    transformIndexHtml: (html: string) => isPublic
      ? html.replace('<title>GeoVision</title>', '<title>GeoVision — 전 세계 공개 카메라 지도</title>\n    <meta name="description" content="전 세계 정부·도로청·관광 웹캠과 유튜브 라이브캠 13만여 대를 3D 지구본 위에서 바로 봅니다." />')
          .replace(/<link rel="manifest"[^>]*>/, '<link rel="manifest" href="/site.webmanifest" />\n    <link rel="apple-touch-icon" href="/icon-180.png" />')
      : html,
  };
  return {
    // max hermes 게이트웨이(caddy) 의 /geovision/ 하위 경로로 서비스
    base: isPublic ? '/app/' : '/geovision/',
    // 공개판 파일 폴더 이름(2026-12-18): 배포 전환 중 404 가 옛 '1년 보관' 설정으로 브라우저에 남은 사람이 있어 새 경로로 옮겼다(vercel.json 도 같이)
    build: isPublic ? { outDir: 'dist-public', assetsDir: 'a' } : undefined,
    plugins: [react(), cesium(), publicHtml],
    resolve: {
      alias: { '@': '/src' },
    },
    server: {
      proxy: {
        '/geovision/api/windy': {
          target: 'https://api.windy.com',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/geovision\/api\/windy/, '/webcams/api/v3'),
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyReq) => {
              proxyReq.setHeader('x-windy-api-key', env.VITE_WINDY_KEY || '');
              proxyReq.removeHeader('origin');
              proxyReq.removeHeader('referer');
            });
          },
        },
      },
    },
  };
});
