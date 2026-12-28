import {createHash,randomUUID} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {readFile,rename,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {imageSize} from 'image-size'
import {z} from 'zod'
import type {FastifyInstance,FastifyRequest} from 'fastify'
import type {installAuth} from './auth.js'
import {HttpError} from './errors.js'
import type {Store} from './store.js'

export const imageLimit=7_500_000
const idPattern='[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}'
const params=z.object({id:z.uuid()})
const draftSchema=z.object({
 title:z.string().max(500),doc:z.object({type:z.literal('doc'),attrs:z.record(z.string(),z.unknown()),content:z.array(z.unknown()).max(5000)}),
 cover:z.record(z.string(),z.unknown()),original:z.string().max(250000),autoUpload:z.boolean().optional(),writing:z.string().max(45000).optional(),
 photos:z.array(z.object({id:z.string().max(40),src:z.string().max(2048),description:z.string().max(250),details:z.string().max(500).optional()})).max(40).optional(),
 documents:z.array(z.object({id:z.string().max(40),name:z.string().max(255),text:z.string().max(45000)})).max(100).optional()
})
function input(req:FastifyRequest){
 const result=draftSchema.safeParse(req.body)
 if(!result.success)throw new HttpError(400,'草稿格式有误或超过大小限制。')
 const json=JSON.stringify(result.data)
 if(/data:image\/|blob:/i.test(json.replace(/"text":"(?:\\.|[^"\\])*"/g,'')))throw new HttpError(400,'有图片尚未保存为私有素材。')
 const images=new Set([...json.matchAll(new RegExp(`/api/assets/(${idPattern})(?![a-f0-9-])`,'gi'))].map(match=>match[1]))
 return {data:result.data,images}
}
function resource(req:FastifyRequest){
 const result=params.safeParse(req.params)
 if(!result.success)throw new HttpError(404,'找不到该资源。')
 return result.data.id
}
export function validateImage(bytes:Buffer,mime:string){
 const types:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/gif':'gif','image/webp':'webp'}
 if(bytes.length>imageLimit)throw new HttpError(413,'图片超过大小限制。')
 try{
  const image=imageSize(bytes)
  if(!types[mime]||image.type!==types[mime]||!image.width||!image.height||image.width*image.height>80_000_000)throw Error()
  return {width:image.width,height:image.height}
 }catch{throw new HttpError(400,'请选择有效的 JPG、PNG、GIF 或 WebP 图片。')}
}
export function installWorkspace(app:FastifyInstance,store:Store,auth:ReturnType<typeof installAuth>){
 const {requireSession,active,limit}=auth
 app.get('/api/drafts',async req=>{
  const {user}=await requireSession(req)
  const offset=z.coerce.number().int().min(0).max(1000000).default(0).safeParse((req.query as {offset?:string})?.offset)
  if(!offset.success)throw new HttpError(400,'列表页码无效。')
  const rows=store.list(user.id,51,offset.data)
  return {items:rows.slice(0,50),more:rows.length>50,total:store.count(user.id)}
 })
 app.get('/api/drafts/:id',async req=>store.draft((await requireSession(req)).user.id,resource(req)))
 app.post('/api/drafts',{bodyLimit:2_000_000},async(req,reply)=>{
  const {user}=await requireSession(req);limit(`save:${user.id}`,120)
  const {data,images}=input(req)
  return reply.code(201).send(store.writeDraft(user.id,data,images))
 })
 app.put('/api/drafts/:id',{bodyLimit:2_000_000},async req=>{
  const {user}=await requireSession(req);limit(`save:${user.id}`,120)
  const {data,images}=input(req)
  const version=z.number().int().positive().safeParse((req.body as {expectedVersion?:unknown}).expectedVersion)
  if(!version.success)throw new HttpError(400,'缺少草稿版本。')
  return store.writeDraft(user.id,data,images,resource(req),version.data)
 })
 app.post('/api/assets',async(req,reply)=>{
  const session=await requireSession(req),owner=session.user.id
  limit(`assets:${owner}`,80)
  if(!req.isMultipart())throw new HttpError(400,'请选择图片文件。')
  const file=await req.file()
  if(!file)throw new HttpError(400,'请选择图片文件。')
  const bytes=await file.toBuffer(),mime=file.mimetype
  const size=validateImage(bytes,mime),hash=createHash('sha256').update(bytes).digest('hex')
  if(!active(req,session))throw new HttpError(401,'会话已失效，请重新登录。')
  const saved=store.findAsset(owner,hash)
  if(saved)return {...saved,url:`/api/assets/${saved.id}`}
  const id=randomUUID(),meta={id,mime,hash,...size},path=join(store.assets,id),temp=path+'.tmp'
  let keep=false
  try{
   await writeFile(temp,bytes,{flag:'wx',mode:0o600});await rename(temp,path)
   if(!active(req,session))throw new HttpError(401,'会话已失效，请重新登录。')
   const existing=store.findAsset(owner,hash)
   if(existing)return {...existing,url:`/api/assets/${existing.id}`}
   store.addAsset(owner,meta);keep=true
   return reply.code(201).send({...meta,url:`/api/assets/${id}`})
  }finally{if(!keep){await rm(temp,{force:true});await rm(path,{force:true})}}
 })
 app.get('/api/assets/:id',async(req,reply)=>{
  const a=store.asset((await requireSession(req)).user.id,resource(req))
  if((req.query as {download?:string}).download==='1'){
   const ext=a.mime==='image/jpeg'?'jpg':a.mime.slice(6)
   reply.header('Content-Disposition',`attachment; filename="${a.id}.${ext}"`)
  }
  return reply.type(a.mime).header('Cross-Origin-Resource-Policy','same-origin').send(createReadStream(join(store.assets,a.id)))
 })
}
export async function assetBytes(store:Store,a:{id:string;hash:string}){
 const bytes=await readFile(join(store.assets,a.id))
 if(createHash('sha256').update(bytes).digest('hex')!==a.hash)throw Error('原图校验失败')
 return bytes
}
