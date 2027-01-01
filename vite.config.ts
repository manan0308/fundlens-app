import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  base: "./",
  publicDir: mode === "candidate" ? ".snapshot/candidate" : ".snapshot/full",
  plugins: [react()],
}));
