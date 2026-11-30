/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        sand: { 50: '#fbf8f4', 100: '#f5efe6', 200: '#ebe0d0', 300: '#dccab1', 400: '#c4a986' },
        stone: { 700: '#4a3f35', 800: '#3a3129', 900: '#2a231d' },
        clay: { 500: '#b5653f', 600: '#9c5333', 700: '#7f4329' },
      },
      fontFamily: {
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
