import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Pitch black foundation
        background: "#000000",
        foreground: "#ffffff",

        // Kalshi Green - Primary accent
        kalshi: {
          DEFAULT: "#00D632",
          50: "#E6FFF0",
          100: "#B3FFD1",
          200: "#80FFB3",
          300: "#4DFF94",
          400: "#1AFF75",
          500: "#00D632",
          600: "#00B32A",
          700: "#008F22",
          800: "#006B19",
          900: "#004711",
        },

        // Refined grays for depth
        surface: {
          DEFAULT: "#0A0A0A",
          50: "#1A1A1A",
          100: "#141414",
          200: "#0F0F0F",
          300: "#0A0A0A",
          400: "#080808",
          500: "#050505",
          600: "#030303",
          700: "#020202",
          800: "#010101",
          900: "#000000",
        },

        // Trading colors
        profit: "#00D632",
        loss: "#FF3B3B",
        warning: "#FFB800",

        // Accent for borders and subtle elements
        border: {
          DEFAULT: "#1F1F1F",
          light: "#2A2A2A",
          hover: "#3A3A3A",
        },

        // Text hierarchy
        text: {
          primary: "#FFFFFF",
          secondary: "#A0A0A0",
          muted: "#606060",
          disabled: "#404040",
        },
      },
      fontFamily: {
        sans: ["var(--font-geist-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-geist-mono)", "monospace"],
        display: ["var(--font-display)", "system-ui", "sans-serif"],
      },
      backgroundImage: {
        "gradient-radial": "radial-gradient(var(--tw-gradient-stops))",
        "glow-green": "radial-gradient(ellipse at center, rgba(0, 214, 50, 0.15) 0%, transparent 70%)",
        "grid-pattern": `linear-gradient(rgba(0, 214, 50, 0.03) 1px, transparent 1px),
                         linear-gradient(90deg, rgba(0, 214, 50, 0.03) 1px, transparent 1px)`,
        "noise": "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E\")",
      },
      backgroundSize: {
        "grid": "40px 40px",
      },
      boxShadow: {
        "glow-sm": "0 0 10px rgba(0, 214, 50, 0.3)",
        "glow-md": "0 0 20px rgba(0, 214, 50, 0.3)",
        "glow-lg": "0 0 40px rgba(0, 214, 50, 0.3)",
        "inner-glow": "inset 0 0 20px rgba(0, 214, 50, 0.1)",
        "card": "0 4px 24px rgba(0, 0, 0, 0.5)",
      },
      animation: {
        "pulse-slow": "pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        "glow": "glow 2s ease-in-out infinite alternate",
        "slide-up": "slideUp 0.5s cubic-bezier(0.16, 1, 0.3, 1)",
        "slide-down": "slideDown 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
        "fade-in": "fadeIn 0.4s ease-out",
        "scale-in": "scaleIn 0.2s ease-out",
      },
      keyframes: {
        glow: {
          "0%": { boxShadow: "0 0 10px rgba(0, 214, 50, 0.3)" },
          "100%": { boxShadow: "0 0 25px rgba(0, 214, 50, 0.5)" },
        },
        slideUp: {
          "0%": { transform: "translateY(10px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
        slideDown: {
          "0%": { transform: "translateY(-10px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
        fadeIn: {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        scaleIn: {
          "0%": { transform: "scale(0.95)", opacity: "0" },
          "100%": { transform: "scale(1)", opacity: "1" },
        },
      },
      borderRadius: {
        "2xl": "16px",
        "3xl": "24px",
      },
    },
  },
  plugins: [],
};

export default config;
