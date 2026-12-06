/** @type {import('tailwindcss').Config} */
// Colors come from CSS variables (set by src/lib/settings.ts) so themes can switch live.
const v = (name) => `rgb(var(${name}) / <alpha-value>)`;
// Surfaces that turn see-through when a background image is set.
const glass = (name) => `rgb(var(${name}) / calc(var(--glass, 1) * <alpha-value>))`;

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: {
          DEFAULT: glass('--c-bg'),
          panel: glass('--c-panel'),
          raised: v('--c-raised'),
          hover: v('--c-hover'),
          active: v('--c-active'),
          solid: v('--c-bg'),
        },
        line: 'rgb(var(--c-line) / 0.08)',
        ink: {
          DEFAULT: v('--c-ink'),
          soft: v('--c-soft'),
          faint: v('--c-faint'),
        },
        accent: {
          DEFAULT: v('--c-accent'),
          hover: v('--c-accent-hover'),
          soft: 'rgb(var(--c-accent) / 0.14)',
        },
      },
      fontFamily: {
        sans: ['"Segoe UI Variable Text"', '"Segoe UI"', 'system-ui', 'sans-serif'],
        display: ['"Segoe UI Variable Display"', '"Segoe UI"', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        pop: '0 12px 40px rgba(0,0,0,0.45), 0 0 0 1px rgb(var(--c-line) / 0.08)',
      },
      keyframes: {
        in: { from: { opacity: 0, transform: 'translateY(4px) scale(0.98)' }, to: { opacity: 1, transform: 'none' } },
        eq: { '0%,100%': { transform: 'scaleY(0.3)' }, '50%': { transform: 'scaleY(1)' } },
      },
      animation: {
        in: 'in 120ms ease-out',
        eq: 'eq 0.9s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
