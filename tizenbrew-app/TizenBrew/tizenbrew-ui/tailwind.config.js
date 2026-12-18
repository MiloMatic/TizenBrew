/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontSize: {
        base: ['2.1vh', '2.8vh'],
      },
      colors: {
        brand: {
          cyan: '#0dc1e9',
          cyanSoft: '#38d3f5',
          indigo: '#6366f1',
          surface: '#111a2e',
          surfaceElevated: '#17233b',
          canvas: '#080d18',
        }
      }
    },
  },
  plugins: [],
}
