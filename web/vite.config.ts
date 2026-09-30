import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// En desarrollo el navegador habla con Vite (5173) y Vite reenvía /api al servidor (8788):
// así no hace falta CORS y la key nunca sale del servidor.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:8788" },
  },
});
