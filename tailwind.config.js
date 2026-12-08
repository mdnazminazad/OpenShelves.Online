/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: '#f5f5f7',
        ink: {
          DEFAULT: '#1d1d1f',
          secondary: 'rgba(29, 29, 31, 0.8)',
          muted: '#6e6e73',
        },
        surface: {
          DEFAULT: '#ffffff',
          field: '#f0f0f2',
          track: '#ededf0',
        },
        inverse: {
          bg: '#000000',
          fg: '#f5f5f7',
          muted: '#98989d',
          border: '#2c2c2e',
        },
      },
      fontFamily: {
        heading: ['"Inter Tight"', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        body: ['"Inter Tight"', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
      },
      borderRadius: {
        xs: '0.375rem',
        s: '0.5rem',
        card: '0.625rem',
        m: '0.75rem',
        l: '1rem',
        xl: '1.25rem',
      },
      boxShadow: {
        caption: '0 0.5rem 1.5rem rgba(29, 29, 31, 0.12)',
        subtle: '0 0.125rem 0.25rem rgba(0, 0, 0, 0.08)',
        'card-glow': '0 0.375rem 0.875rem -0.5rem rgba(255, 255, 255, 0.35)',
      },
    },
  },
  plugins: [],
};
