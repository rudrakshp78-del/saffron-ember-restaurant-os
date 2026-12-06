/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      colors: {
        ember: {
          50: '#fff6f2',
          100: '#ffe9df',
          200: '#ffd0bd',
          500: '#d9532f',
          600: '#c2411f',
          700: '#9a3116',
        },
        alabaster: '#faf8f5',
        espresso: '#1c1917',
      },
    },
  },
  plugins: [],
};
