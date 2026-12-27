import {randomBytes} from 'node:crypto'
import type {FastifyInstance,FastifyRequest} from 'fastify'
import {z} from 'zod'
import {HttpError} from './errors.js'
import type {Store} from './store.js'

const credentials=z.object({studentId:z.string().trim().regex(/^\d{4,32}$/),password:z.string().min(1).max(256)})
const cookieName='qingjian_session'
const sessionAge=8*60*60*1000
const checkAge=5*60*1000
export type Env=Record<string,string|undefined>
export class SessionChanged extends HttpError{constructor(){super(409,'登录账号已变更，请重新确认身份。')}}
export type User={id:number;name:string}

type Session={user:User;token:string;workspace:string;expires:number;checkAt:number;checking?:Promise<void>}
function secret(){return randomBytes(32).toString('hex')}
export function installAuth(app:FastifyInstance,env:Env,store:Store){
 const sessions=new Map<string,Session>()
 const buckets=new Map<string,{count:number;until:number}>()
 function sweep(){
  const now=Date.now()
  for(const [id,value] of sessions)if(value.expires<=now)sessions.delete(id)
  for(const [id,value] of buckets)if(value.until<=now)buckets.delete(id)
 }
 const timer=setInterval(sweep,60_000).unref()
 app.addHook('onClose',async()=>clearInterval(timer))
 function limit(key:string,maximum:number,interval=60_000){
  const now=Date.now()
  let bucket=buckets.get(key)
  if(!bucket||bucket.until<=now){bucket={count:0,until:now+interval};buckets.set(key,bucket)}
  if(++bucket.count>maximum)throw new HttpError(429,'请求过于频繁，请稍后重试。')
 }
 function sid(req:FastifyRequest){return req.headers.cookie?.match(/(?:^|;\s*)qingjian_session=([a-f0-9]{64})(?:;|$)/)?.[1]||''}
 function cookie(value:string){return `${cookieName}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${value?sessionAge/1000:0}`}
 async function upstream(route:string,method:string,body?:unknown,token?:string){
  if(!env.UNIFIED_AUTH_BASE_URL)throw new HttpError(503,'尚未配置校内统一认证。')
  try{
   const url=new URL('/api/v1/students/'+route,env.UNIFIED_AUTH_BASE_URL)
   if(token)url.searchParams.set('token',token)
   const res=await fetch(url,{method,headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(7000)})
   if(res.status===401||res.status===403)throw new HttpError(401,'身份验证未通过。')
   if(!res.ok)throw Error()
   const result=await res.json()
   if(result.code===401||result.code===403)throw new HttpError(401,'身份验证未通过。')
   if(result.code!==200)throw Error()
   return result.data as unknown
  }catch(err){if(err instanceof HttpError)throw err;throw new HttpError(503,'统一认证暂不可用，请稍后重试。')}
 }
 async function verify(token:string){
  const result=await upstream('validation-token','POST',undefined,token)
  if(result===false)throw new HttpError(401,'会话已失效，请重新登录。')
  if(result!==true)throw new HttpError(503,'统一认证返回异常，请稍后重试。')
 }
 async function requireSession(req:FastifyRequest){
  const id=sid(req),s=sessions.get(id)
  if(!s||s.expires<=Date.now()){sessions.delete(id);throw new HttpError(401,'请先登录。')}
  // Server-side fence: an old tab must never use a new account's cookie for a workspace request.
  if(req.url!=='/api/auth/session'&&!req.url.startsWith('/api/assets/')&&req.headers['x-studio-workspace']!==s.workspace)throw new SessionChanged()
  if(req.method!=='GET'&&req.headers['x-studio-workspace']!==s.workspace)throw new SessionChanged()
  if(s.checkAt<=Date.now()){
   s.checking??=verify(s.token).then(()=>{s.checkAt=Date.now()+checkAge}).catch(err=>{if(err instanceof HttpError&&err.statusCode===401)sessions.delete(id);throw err}).finally(()=>{s.checking=undefined})
   await s.checking
  }
  if(!active(req,s))throw new HttpError(401,'会话已失效，请重新登录。')
  return s
 }
 function active(req:FastifyRequest,s:Session){return sessions.get(sid(req))===s&&s.expires>Date.now()}
 app.post('/api/auth/login',{bodyLimit:4096},async(req,reply)=>{
  limit(`login:${req.ip}`,12,300_000)
  const parsed=credentials.safeParse(req.body)
  if(!parsed.success)throw new HttpError(400,'请输入正确格式的学号和密码。')
  const data=z.object({token:z.string().min(1).max(4096),name:z.string().max(150).optional().catch(undefined)})
  let login:z.infer<typeof data>,userId:number
  try{
   login=data.parse(await upstream('login','POST',parsed.data))
   await verify(login.token)
   const raw=await upstream('get-student-database-table-id','GET',undefined,login.token)
   userId=z.number().int().positive().parse(typeof raw==='string'&&/^\d+$/.test(raw)?Number(raw):raw)
  }catch(err){
   if(err instanceof HttpError&&err.statusCode===401)throw new HttpError(401,'登录未通过，请检查学号和密码。')
   throw new HttpError(503,'统一认证暂不可用，请稍后重试。')
  }
  const user=store.user(userId,login.name?.trim()||'同学')
  const id=secret(),workspace=secret()
  sessions.delete(sid(req));sessions.set(id,{user,workspace,token:login.token,expires:Date.now()+sessionAge,checkAt:Date.now()+checkAge})
  return reply.header('Set-Cookie',cookie(id)).send({user,workspace})
 })
 app.get('/api/auth/session',async req=>{const {user,workspace}=await requireSession(req);return {user,workspace}})
 app.post('/api/auth/logout',async(req,reply)=>{
  const id=sid(req),s=sessions.get(id)
  if(s&&req.headers['x-studio-workspace']!==s.workspace)throw new SessionChanged()
  sessions.delete(id)
  return reply.header('Set-Cookie',cookie('')).send({ok:true})
 })
 return {requireSession,limit,active}
}
