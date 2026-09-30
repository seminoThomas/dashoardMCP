import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// En desarrollo el navegador habla con Vite (5173) y Vite reenvía /api al servidor del dashboard
// (DASHBOARD_HOST/DASHBOARD_PORT del .env de la raíz, por defecto 127.0.0.1:8788):
// así no hace falta CORS y la key nunca sale del servidor.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL("..", import.meta.url)), "DASHBOARD_");
  const rawHost = env.DASHBOARD_HOST || "127.0.0.1";
  const host = rawHost === "0.0.0.0" || rawHost === "::" ? "127.0.0.1" : rawHost;
  const port = env.DASHBOARD_PORT || "8788";
  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: { "/api": `http://${host}:${port}` },
    },
  };
});
