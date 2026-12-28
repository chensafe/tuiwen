import {createHmac} from 'node:crypto'
import type {Store} from './store.js'

export type QiniuConfig={accessKey:string;secretKey:string;bucket:string;domain:string;region:string;prefix:string}

const mimeExtensions:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'}

function encode(value:string|Buffer):string{
 return Buffer.from(value).toString('base64').replace(/\+/g,'-').replace(/\//g,'_')
}

// Query Kodo directly: the CDN may still cache a deleted file or an earlier miss.
async function stat(config:QiniuConfig,key:string,signal:AbortSignal){
 const host=`rs-${config.region}.qiniuapi.com`
 const path=`/stat/${encode(`${config.bucket}:${key}`)}`
 const date=new Date().toISOString().replace(/[-:]|\.\d{3}/g,'')
 const type='application/x-www-form-urlencoded'
 const signing=`GET ${path}\nHost: ${host}\nContent-Type: ${type}\nX-Qiniu-Date: ${date}\n\n`
 const signature=encode(createHmac('sha1',config.secretKey).update(signing).digest())
 const headers={'Content-Type':type,'X-Qiniu-Date':date,Authorization:`Qiniu ${config.accessKey}:${signature}`}
 const response=await fetch(`https://${host}${path}`,{headers,signal,redirect:'error'})
 if(response.status===612)return null
 if(!response.ok)throw Error(`七牛云查询失败（${response.status}）`)
 const result=await response.json() as {hash?:string;status?:number;fsize?:number;putTime?:number}
 if(!result.hash||result.status===1)throw Error('七牛云图片不可用')
 return {bytes:result.fsize??null,uploaded:result.putTime?Math.floor(result.putTime/10000):Date.now()}
}

type Source={hash:string;mime:string;cached?:unknown;read?:()=>Promise<Buffer<ArrayBuffer>>}
type Published={key:string;id:number}

export function qiniuPublisher(images:Store['qiniu']){
 const pending=new Map<string,Promise<Published|null>>()
 return async(config:QiniuConfig,owner:number,source:Source,signal:AbortSignal,checkSession:()=>void)=>{
  const {bucket,prefix,domain}=config,{hash,mime,read,cached}=source
  const ext=mimeExtensions[mime]
  if(!ext)throw Error('图片格式不受支持')
  async function resolve(){
   const known=images.key(bucket,prefix,hash)
   let key=known??`${prefix}/sha256/${hash}.${ext}`
   let info=await stat(config,key,signal)
   if(!info){
    if(!read)return null
    checkSession()
    const bytes=await read()
    checkSession()
    if(!known)key=images.reserve(bucket,prefix,hash,owner,ext,bytes.length)
    await uploadToQiniu(config,key,mime,bytes,signal)
    info={bytes:bytes.length,uploaded:Date.now()}
   }
   return {key,id:images.confirm(bucket,prefix,hash,key,info.bytes,info.uploaded)}
  }
  // Share only the cloud operation. Each caller keeps its own session and usage record.
  const scope=JSON.stringify([bucket,prefix,hash])
  let job=pending.get(scope)
  if(!job){
   job=resolve()
   if(read)pending.set(scope,job)
  }
  let result
  try{result=await job}finally{if(pending.get(scope)===job)pending.delete(scope)}
  checkSession()
  if(result){
   images.use(result.id,owner,Date.now())
   return `${domain}/${result.key}`
  }
  // A browser-provided UUID link cannot establish a site-wide hash mapping.
  if(prefix==='qingjian'&&typeof cached==='string'&&cached.startsWith(`${domain}/`)){
   const legacy=cached.slice(domain.length+1)
   if(/^qingjian\/\d{4}-\d{2}-\d{2}\/[a-f0-9-]{36}\.(jpg|png|gif|webp)$/.test(legacy)&&await stat(config,legacy,signal))return cached
  }
  return null
 }
}

function uploadToken(config:QiniuConfig,key:string):string{
 const policy=encode(JSON.stringify({scope:`${config.bucket}:${key}`,deadline:Math.floor(Date.now()/1000)+600,insertOnly:1,detectMime:1,mimeLimit:'image/jpeg;image/png;image/gif;image/webp'}))
 const signature=createHmac('sha1',config.secretKey).update(policy).digest()
 return `${config.accessKey}:${encode(signature)}:${policy}`
}

async function uploadToQiniu(config:QiniuConfig,key:string,mime:string,bytes:Buffer<ArrayBuffer>,signal:AbortSignal){
 const file=new Blob([bytes],{type:mime})
 const form=new FormData()
 form.set('token',uploadToken(config,key))
 form.set('key',key)
 form.set('file',file,key.split('/').pop())
 const host=config.region==='z0'?'up.qiniup.com':`up-${config.region}.qiniup.com`
 const response=await fetch(`https://${host}/`,{method:'POST',body:form,signal,redirect:'error'})
 // Another client may have inserted the same image between stat and upload.
 if(response.status===614&&await stat(config,key,signal))return
 if(!response.ok)throw Error(`七牛云上传失败（${response.status}）`)
 const result=await response.json() as {key?:unknown}
 if(result.key!==key)throw Error('七牛云返回的图片标识无效')
}
