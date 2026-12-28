import {createHash,createHmac} from 'node:crypto'

export type QiniuConfig={accessKey:string;secretKey:string;bucket:string;domain:string;region:string;prefix:string}

const mimeExtensions:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'}

function encode(value:string|Buffer):string{
 return Buffer.from(value).toString('base64').replace(/\+/g,'-').replace(/\//g,'_')
}

function imageKey(prefix:string,hash:string,mime:string){
 return `${prefix}/sha256/${hash}.${mimeExtensions[mime]}`
}

// Query Kodo directly: the CDN may still cache a deleted file or an earlier miss.
async function exists(config:QiniuConfig,key:string,signal:AbortSignal){
 const host=`rs-${config.region}.qiniuapi.com`
 const path=`/stat/${encode(`${config.bucket}:${key}`)}`
 const date=new Date().toISOString().replace(/[-:]|\.\d{3}/g,'')
 const type='application/x-www-form-urlencoded'
 const signing=`GET ${path}\nHost: ${host}\nContent-Type: ${type}\nX-Qiniu-Date: ${date}\n\n`
 const signature=encode(createHmac('sha1',config.secretKey).update(signing).digest())
 const headers={'Content-Type':type,'X-Qiniu-Date':date,Authorization:`Qiniu ${config.accessKey}:${signature}`}
 const response=await fetch(`https://${host}${path}`,{headers,signal,redirect:'error'})
 if(response.status===612)return false
 if(!response.ok)throw Error(`七牛云查询失败（${response.status}）`)
 const result=await response.json() as {hash?:string;status?:number}
 if(!result.hash||result.status===1)throw Error('七牛云图片不可用')
 return true
}

export async function findQiniuImage(config:QiniuConfig,hash:string,mime:string,cached:unknown,signal:AbortSignal){
 const key=imageKey(config.prefix,hash,mime)
 if(await exists(config,key,signal))return `${config.domain}/${key}`
 // Previous releases used date/UUID keys. Only check known legacy paths in this bucket.
 if(config.prefix==='qingjian'&&typeof cached==='string'&&cached.startsWith(`${config.domain}/`)){
  const legacy=cached.slice(config.domain.length+1)
  if(/^qingjian\/\d{4}-\d{2}-\d{2}\/[a-f0-9-]{36}\.(jpg|png|gif|webp)$/.test(legacy)&&await exists(config,legacy,signal))return cached
 }
 return null
}

function uploadToken(config:QiniuConfig,key:string):string{
 const policy=encode(JSON.stringify({scope:`${config.bucket}:${key}`,deadline:Math.floor(Date.now()/1000)+600,insertOnly:1,detectMime:1,mimeLimit:'image/jpeg;image/png;image/gif;image/webp'}))
 const signature=createHmac('sha1',config.secretKey).update(policy).digest()
 return `${config.accessKey}:${encode(signature)}:${policy}`
}

export async function uploadToQiniu(config:QiniuConfig,image:string,signal:AbortSignal):Promise<string>{
 const comma=image.indexOf(',')
 const mime=image.slice(5,image.indexOf(';'))
 if(!mimeExtensions[mime])throw Error('图片格式不受支持')
 const bytes=Buffer.from(image.slice(comma+1),'base64')
 const key=imageKey(config.prefix,createHash('sha256').update(bytes).digest('hex'),mime)
 const file=new Blob([bytes],{type:mime})
 const form=new FormData()
 form.set('token',uploadToken(config,key))
 form.set('key',key)
 form.set('file',file,key.split('/').pop())
 const host=config.region==='z0'?'up.qiniup.com':`up-${config.region}.qiniup.com`
 const response=await fetch(`https://${host}/`,{method:'POST',body:form,signal,redirect:'error'})
 // Another client may have inserted the same image between stat and upload.
 if(response.status===614&&await exists(config,key,signal))return `${config.domain}/${key}`
 if(!response.ok)throw Error(`七牛云上传失败（${response.status}）`)
 const result=await response.json() as {key?:unknown}
 if(result.key!==key)throw Error('七牛云返回的图片标识无效')
 return `${config.domain}/${key}`
}
