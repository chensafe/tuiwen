import {createHash} from 'node:crypto'
import {defineConfig,loadEnv} from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import {api} from './server/api'
import {studioHost} from './server/network'

export default defineConfig(({mode})=>{
 const env=loadEnv(mode,process.cwd(),'STUDIO_')
 const host=studioHost(env)
 const target=env.STUDIO_UPLOAD_PROVIDER==='qiniu'?['qiniu',env.STUDIO_QINIU_BUCKET,env.STUDIO_QINIU_DOMAIN]:['custom',env.STUDIO_UPLOAD_URL]
 return {
  define:{'import.meta.env.IMAGE_PROVIDER':JSON.stringify(target[0]),'import.meta.env.IMAGE_TARGET':JSON.stringify(createHash('sha256').update(JSON.stringify(target)).digest('hex'))},
  server:{host},
  preview:{host},
  plugins:[react(),tailwind(),{name:'studio-api',configureServer:api,configurePreviewServer:api}]
 }
})
