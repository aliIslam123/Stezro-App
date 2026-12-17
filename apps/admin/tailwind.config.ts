import type { Config } from "tailwindcss";

const role = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

/** Colour roles live in globals.css, one set per theme, and match the mobile app. */
const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        page: role("page"),
        card: role("card"),
        side: role("side"),
        field: role("field"),
        line: role("line"),
        ink: role("ink"),
        soft: role("soft"),
        faint: role("faint"),
        gold: role("gold"),
        "on-gold": role("on-gold"),
        good: role("good"),
        wait: role("wait"),
        bad: role("bad"),
      },
      borderRadius: { card: "10px" },
    },
  },
  plugins: [],
};
export default config;
