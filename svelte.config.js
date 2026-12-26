// Tauri doesn't have a Node.js server to do proper SSR
// so we use adapter-static with a fallback to index.html to put the site in SPA mode
// See: https://svelte.dev/docs/kit/single-page-apps
// See: https://v2.tauri.app/start/frontend/sveltekit/ for more info
import adapter from "@sveltejs/adapter-static";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";

// Hindari race condition virtual CSS (?svelte&type=style&lang.css) di vite-plugin-svelte v7 + Vite 8 saat dev
// dengan menyuntikkan CSS komponen langsung ke JS pada mode `vite dev`; build produksi tetap memakai CSS eksternal.
const isViteDev =
  process.argv.includes("dev") &&
  !process.argv.includes("build") &&
  !process.argv.includes("preview");

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  vitePlugin: {
    emitCss: !isViteDev,
  },
  kit: {
    adapter: adapter({
      fallback: "index.html",
    }),
  },
};

export default config;
