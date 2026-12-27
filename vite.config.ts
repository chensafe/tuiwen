import {defineConfig,loadEnv} from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import {studioHost} from './server/network.js'

export default defineConfig(({mode})=>{
 const env={...loadEnv(mode,process.cwd(),'STUDIO_'),...process.env}
 return {
  server:{host:studioHost(env),proxy:{'/api':{target:`http://127.0.0.1:${env.STUDIO_PORT||3000}`,changeOrigin:false}}},
  plugins:[react(),tailwind()]
 }
})
