/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      screens: {
        short: { raw: "(max-height: 480px)" },
      },
      colors: {
        onyx: {
          950: "#07080b",
          900: "#0d1016",
          800: "#151922",
          700: "#1d2330",
          accent: "#8aa4ff",
        },
      },
    },
  },
  plugins: [],
};
