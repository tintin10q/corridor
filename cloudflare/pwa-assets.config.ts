// Icons for the web app manifest, made from static/icons/logo.svg by `npm run build:icons`.
import { defineConfig, minimal2023Preset } from "@vite-pwa/assets-generator/config";

const boardBrown = "#7b4a2a"; // fills the padding of icons that must be square, so the logo looks like a board
const background = { resizeOptions: { background: boardBrown } };

export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, ...background, padding: 0.2 }, // Android crops up to a circle
    apple: { ...minimal2023Preset.apple, ...background, padding: 0.1 }, // iOS rounds the corners itself
  },
  images: ["../static/icons/logo.svg"],
});
