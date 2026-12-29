import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {lookup} from 'node:dns'
import {isIP} from 'node:net'
import ipaddr from 'ipaddr.js'
import {Agent,fetch as safeFetch} from 'undici'
import {z} from 'zod'
import type {Env} from './auth.js'
import type {Store} from './store.js'
import {AIError,endpoint,type Config} from './ai.js'
import {HttpError} from './errors.js'

const modelInput=z.object({url:z.string().trim().max(2048),model:z.string().trim().min(1).max(256),key:z.string().trim().max(4096).regex(/^[!-~]*$/)})
function ipv4Range(address:string){return ipaddr.IPv4.isValid(address)?ipaddr.IPv4.parse(address).range():null}
export function personalModels(env:Env,store:Store){
 const allowed=new Set((env.STUDIO_AI_ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean).map(s=>new URL(s).origin))
 const lan=env.STUDIO_AI_ALLOW_LAN==='true'
 const permitted=(address:string)=>{const range=ipv4Range(address);return range==='unicast'||(lan&&range==='private')}
 const key=env.STUDIO_AI_ENCRYPTION_KEY
 if(key&&!/^[a-fA-F0-9]{64}$/.test(key))throw Error('STUDIO_AI_ENCRYPTION_KEY 必须是 64 位十六进制。')
 const agent=new Agent({connect:{lookup(host,_options,callback){
  // Choose only a vetted IPv4 address and use it for this exact connection.
  lookup(host,{all:true,family:4},(err,records)=>{
   if(err)return callback(err,'',4)
   if(!records.length||records.some(r=>!permitted(r.address)))return callback(Error('不允许访问此模型地址。'),'',4)
   callback(null,records[0].address,4)
  })
 }},autoSelectFamily:false})
 function target(address:string){
  const url=new URL(endpoint(address)),host=url.hostname.replace(/^\[|\]$/g,'')
  if(allowed.has(url.origin))return url.href
  if(/^localhost\.?$/i.test(host)||(isIP(host)?!permitted(host):(!lan&&!host.includes('.'))))throw new AIError(lan?'请输入可访问的 IPv4 模型地址，不支持本机回环或链路本地地址。':'内网模型需由部署方开启访问或加入允许名单。')
  if(url.protocol==='https:'&&url.port&&!(lan&&ipv4Range(host)==='private'))throw new AIError('HTTPS 非标准端口请使用内网 IPv4 地址，或由部署方放行该接口。')
  return url.href
 }
 function encryptionKey(){
  if(!key)throw new HttpError(503,'此服务尚未配置个人 AI 密钥加密。')
  return Buffer.from(key,'hex')
 }
 function current(owner:number):Config|null{
  const saved=store.getAI(owner)
  if(!saved)return null
  const {url,model,secret}=saved
  try{
   const [iv,tag,bytes]=secret.split('.').map(v=>Buffer.from(v,'base64url'))
   const cipher=createDecipheriv('aes-256-gcm',encryptionKey(),iv)
   cipher.setAAD(Buffer.from(JSON.stringify([owner,url,model])));cipher.setAuthTag(tag)
   const token=Buffer.concat([cipher.update(bytes),cipher.final()]).toString('utf8')
   return {url:target(url),model,key:token,transport:allowed.has(new URL(url).origin)?undefined:async(url,init)=>safeFetch(url,{...init,dispatcher:agent})}
  }catch{throw new AIError('无法使用已保存的个人配置，请重新设置 API。')}
 }
 function resolve(owner:number,input:unknown):Config{
  const parsed=modelInput.safeParse(input)
  if(!parsed.success)throw new AIError('请检查模型地址、模型名称和 API 密钥。')
  const {url,model,key}=parsed.data,address=target(url)
  const existing=store.getAI(owner)
  const token=key||(existing?.url===address?current(owner)?.key:undefined)
  if(!token)throw new AIError('首次配置或更换接口地址时，请输入对应的 API 密钥。')
  return {url:address,model,key:token,transport:allowed.has(new URL(address).origin)?undefined:async(url,init)=>safeFetch(url,{...init,dispatcher:agent})}
 }
 return {current,resolve,close:()=>agent.close(),reset:(owner:number)=>store.clearAI(owner),
  status(owner:number){const row=store.getAI(owner);let ready=false;try{ready=!!current(owner)}catch{}return {url:row?.url||'',model:row?.model||'',hasKey:ready,local:!!row,ready}},
  save(owner:number,{url,model,key}:Config){
   const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',encryptionKey(),iv)
   cipher.setAAD(Buffer.from(JSON.stringify([owner,url,model])))
   const bytes=Buffer.concat([cipher.update(key,'utf8'),cipher.final()])
   store.putAI(owner,url,model,[iv,cipher.getAuthTag(),bytes].map(v=>v.toString('base64url')).join('.'))
  }}
}
