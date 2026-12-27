import {loadEnvFile} from 'node:process'
import {createApp} from './app.js'
import {studioHost} from './network.js'

for(const file of ['.env.local','.env']){
 try{loadEnvFile(file)}catch(err){if((err as NodeJS.ErrnoException).code!=='ENOENT')throw err}
}
const port=Number(process.env.STUDIO_PORT||3000)
const host=studioHost(process.env)
try{
 const app=await createApp(process.env)
 for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,()=>{void app.close().catch(()=>{process.exitCode=1})})
 await app.listen({host,port})
 console.log(`青简已启动：${host}:${port}`)
}catch(err){console.error('青简启动失败：',err instanceof Error?err.message:'未知错误');process.exitCode=1}
