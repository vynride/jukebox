import { defineConfig } from "vite";

// The real deployment is `npm start`: the Node server in server/index.ts serves
// the built client AND owns the WebSocket. This dev proxy only exists so
// `npm run dev` (Vite HMR) can reach the same ws server during development.
export default defineConfig({
  server: {
    proxy: {
      "/ws": { target: "ws://localhost:8787", ws: true },
      "/media": { target: "http://localhost:8787" }
    }
  }
});
