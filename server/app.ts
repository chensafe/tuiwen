import Fastify from 'fastify'
import multipart from '@fastify/multipart'
import staticFiles from '@fastify/static'
import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {installAPI} from './api.js'
import {installAuth,SessionChanged,type Env} from './auth.js'
import {HttpError} from './errors.js'
import {personalModels} from './personalAI.js'
import {createStore} from './store.js'
import {imageLimit,installWorkspace} from './workspace.js'

export async function createApp(env:Env){
 const app=Fastify({logger:false,requestTimeout:30000,bodyLimit:50000})
 const store=createStore(env.STUDIO_DATA_DIR||'data')
 app.addHook('onClose',async()=>store.close())
 try{
  const models=personalModels(env,store)
  app.addHook('onClose',async()=>{await models.close()})
  app.addHook('onRequest',async(req,reply)=>{
   reply.header('X-Content-Type-Options','nosniff').header('Referrer-Policy','no-referrer').header('X-Frame-Options','DENY')
   if(!req.url.startsWith('/api/'))return
   reply.header('Cache-Control','no-store')
   if(req.method!=='GET'&&req.method!=='HEAD'){
    const origin=req.headers.origin,host=req.headers.host
    if((origin&&origin!==`http://${host}`&&origin!==`https://${host}`)||req.headers['sec-fetch-site']==='cross-site'||req.headers['x-studio-client']!=='1')throw new HttpError(403,'需要同源页面请求。')
   }
  })
  app.setErrorHandler((err,_req,reply)=>{
   if(err instanceof SessionChanged)reply.header('x-studio-session-changed','1')
   if(err instanceof HttpError)return reply.code(err.statusCode).send({error:err.message})
   const status=(err as {statusCode?:number}).statusCode
   if(status===413)return reply.code(413).send({error:'提交内容超过大小限制。'})
   if(status&&status>=400&&status<500)return reply.code(status).send({error:'请求内容无效。'})
   return reply.code(500).send({error:'服务未能完成操作，请重试。'})
  })
  app.setNotFoundHandler((_req,reply)=>reply.code(404).send({error:'找不到该资源。'}))
  app.get('/api/health',async()=>({ok:true}))
  await app.register(multipart,{limits:{files:1,fields:0,parts:2,fileSize:imageLimit+1}})
  const auth=installAuth(app,env,store)
  installWorkspace(app,store,auth)
  installAPI(app,env,store,auth,models)
  const root=resolve('dist')
  if(existsSync(resolve(root,'index.html'))){
   await app.register(staticFiles,{root,index:['index.html'],dotfiles:'ignore',cacheControl:false})
   for(const path of ['/login','/workspace','/editor/:id'])app.get(path,async(_req,reply)=>reply.type('text/html').sendFile('index.html'))
  }
  return app
 }catch(err){await app.close();throw err}
}
