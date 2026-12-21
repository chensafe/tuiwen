import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { api } from './server/api'
export default defineConfig({ plugins: [react(),tailwind(),{name:'studio-api',configureServer:api,configurePreviewServer:api}] })
