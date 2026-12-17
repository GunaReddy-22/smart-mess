/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#1B2A41',
        'ink-soft': '#4A586B',
        'mess-a': '#0E7C7B',
        'mess-b': '#7A2E65',
        'entry-ok': '#1A7F37',
        rejected: '#C62828',
        'caution-bg': '#FBEBCB',
        'caution-text': '#5E3700',
        canvas: '#EDF0F3',
      },
      fontFamily: {
        display: ['Archivo', 'system-ui', 'sans-serif'],
        sans: ['"Atkinson Hyperlegible"', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        control: '8px',
        surface: '10px',
        pass: '14px',
      },
    },
  },
  plugins: [],
};
