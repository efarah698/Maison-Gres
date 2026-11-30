import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// VITE_BASE is set by the GitHub Actions workflow to "/<repo-name>/".
// For a user site (username.github.io) or local dev it falls back to "./".
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE || './',
})
