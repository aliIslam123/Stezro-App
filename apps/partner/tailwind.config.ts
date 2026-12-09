import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        champagne: "#D8B677",
        "champagne-light": "#B9A487",
        "pulse-teal": "#26E3D1",
        "light-primary": "#8A6B3F",
        "light-pulse": "#166E67",
        "light-surface": "#F7F5F0",
        "light-surface-secondary": "#EFECE4",
        "light-surface-card": "#FFFFFF",
        "light-outline": "#D4CFC4",
        "dark-primary": "#D8B677",
        "dark-pulse": "#26E3D1",
        "dark-surface": "#0A0B0C",
        "dark-surface-secondary": "#0F1A1D",
        "dark-surface-card": "#171A1D",
        "dark-outline": "#2B3236",
      },
      fontFamily: {
        display: ['"Bodoni Moda"', "serif"],
        sans: ['"Raleway"', '"IBM Plex Sans Arabic"', "sans-serif"],
        mono: ['"Source Code Pro"', "monospace"],
      },
    },
  },
  plugins: [],
};
export default config;
