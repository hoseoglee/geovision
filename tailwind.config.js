/** @type {import('tailwindcss').Config} */
// hermes 웹 "다크 글래스" 테마(project_hermes/web/glass-theme.css)에 맞춘 팔레트.
// 원칙: 딥 차콜 · 무채색 강조 · 의미색은 빨강/주황/에메랄드만.
// 컴포넌트 수백 곳의 클래스를 고치는 대신 팔레트 자체를 바꿔 한 번에 통일한다.

// 무채색 강조(구 cyan/blue/sky/purple 등 장식용 색 → 밝은 회색 계열)
const accent = {
  50: '#fafafa', 100: '#f4f4f5', 200: '#e4e4e7', 300: '#e4e4e7', 400: '#d4d4d8',
  500: '#a1a1aa', 600: '#71717a', 700: '#3f3f46', 800: '#2b2b2d', 900: '#232325', 950: '#19191b',
};
// 의미색 — hermes --green #34d399 / --red #ff453a / --yellow #ff9f0a
const good = {
  50: '#ecfdf5', 100: '#d1fae5', 200: '#a7f3d0', 300: '#6ee7b7', 400: '#34d399',
  500: '#34d399', 600: '#10b981', 700: '#047857', 800: '#065f46', 900: '#064e3b', 950: '#022c22',
};
const bad = {
  50: '#fff1f0', 100: '#ffe0de', 200: '#ffc2bd', 300: '#ff8a80', 400: '#ff6b61',
  500: '#ff453a', 600: '#e0352b', 700: '#b3261e', 800: '#7f1d18', 900: '#5c1512', 950: '#330b09',
};
const warn = {
  50: '#fff8eb', 100: '#ffefcc', 200: '#ffdd99', 300: '#ffc35c', 400: '#ffb340',
  500: '#ff9f0a', 600: '#e08a00', 700: '#b36e00', 800: '#7a4b00', 900: '#5c3800', 950: '#331f00',
};
// 바탕 회색 — hermes --bg #131315 / --surface #19191b / --overlay #232325
const zinc = {
  50: '#fafafa', 100: '#f4f4f5', 200: '#e4e4e7', 300: '#d4d4d8', 400: '#a1a1aa',
  500: '#8a8a93', 600: '#71717a', 700: '#3a3a3e', 800: '#232325', 900: '#19191b', 950: '#131315',
};

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        zinc, gray: zinc, slate: zinc, neutral: zinc, stone: zinc,
        cyan: accent, sky: accent, blue: accent, teal: accent, indigo: accent,
        violet: accent, purple: accent, fuchsia: accent, pink: accent, rose: bad,
        emerald: good, green: good, lime: good,
        red: bad,
        yellow: warn, amber: warn, orange: warn,
      },
      fontFamily: {
        sans: ['Inter', 'Pretendard Variable', 'Pretendard', '-apple-system', 'Segoe UI', 'sans-serif'],
        // 숫자·좌표만 고정폭 — 제목·라벨은 hermes 처럼 Inter (index.css 에서 font-mono 라벨 완화)
        mono: ['JetBrains Mono', 'SF Mono', 'Menlo', 'monospace'],
      },
      letterSpacing: {
        // 네온 HUD 식 넓은 자간 → hermes 의 절제된 자간
        wide: '0.01em', wider: '0.03em', widest: '0.06em',
      },
      keyframes: {
        slideIn: {
          '0%': { opacity: '0', transform: 'translateY(20px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        slideIn: 'slideIn 0.2s ease-out',
      },
    },
  },
  plugins: [],
};
