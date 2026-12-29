import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  base: "./",
  publicDir: mode === "sample" ? ".snapshot/sample" : ".snapshot/full",
  plugins: [react()],
}));
