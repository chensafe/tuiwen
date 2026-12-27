import {sha256} from '@noble/hashes/sha256'
import {bytesToHex} from '@noble/hashes/utils'
import {get,set} from 'idb-keyval'
import {useEffect,useRef,useState} from 'react'
import {assetPath} from './draftStorage'
import {imageSettings,post} from './studioApi'
import type {Editor} from '@tiptap/core'

const pending=new Map<string,Promise<string>>()
const imagePattern=/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i

// Only inspect rendered image slots, never captions, unused materials or document text.
export function bodyImages(root:Element,urls?:ReadonlyMap<string,string>){
 const found=new Set<string>()
 function resolve(src:string){
  if(!imagePattern.test(src)&&!assetPath.test(src))return src
  found.add(src)
  return urls?.get(src)||src
 }
 for(const el of [root,...root.querySelectorAll('img,image,[style]')]){
  for(const attr of el.matches('img')?['src']:el.matches('image')?['href','xlink:href']:[]){
   const src=el.getAttribute(attr)
   if(!src)continue
   const next=resolve(src)
   if(next!==src)el.setAttribute(attr,next)
  }
  const style=el.getAttribute('style')
  if(style&&/(data:image\/|\/api\/assets\/)/.test(style)){
   const next=style.replace(/url\(\s*(['"]?)((?:data:image\/|\/api\/assets\/)[^'")]+)\1\s*\)/gi,(match,_,src)=>{
    const url=resolve(src)
    return url===src?match:`url("${url}")`
   })
   if(next!==style)el.setAttribute('style',next)
  }
 }
 return found
}

async function imageRequest(path:string,data:object){
 if(imageSettings())return (await post(path.slice(5),data)).url
 const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 const result=await response.json()
 if(!response.ok)throw Error(result.error||'图片处理失败')
 return result.url
}

export async function uploadImage(image:string,stillNeeded=()=>true):Promise<string>{
 const config=imageSettings(),assetId=assetPath.exec(image)?.[1]
 const valid=()=>stillNeeded()&&(!config||imageSettings()?.workspace===config.workspace)
 if(assetId){
  if(!valid())throw Error('已取消上传')
  const url=new URL(await imageRequest('/api/images',{assetId}))
  if(url.protocol!=='https:')throw Error('图床没有返回 HTTPS 地址')
  return url.href
 }
 if(!imagePattern.test(image))throw Error('图片格式不受支持')
 const binary=atob(image.slice(image.indexOf(',')+1))
 const bytes=new Uint8Array(binary.length)
 for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i)
 const hash=bytesToHex(sha256(bytes))
 const key=`image-upload:${config?.owner??'local'}:${config?.imageTarget??import.meta.env.IMAGE_TARGET}:${hash}`
 const qiniu=(config?.imageProvider??import.meta.env.IMAGE_PROVIDER)==='qiniu'
 const cached=await get<string>(key).catch(()=>undefined)
 if(!qiniu&&cached?.startsWith('https://'))return cached
 if(!valid())throw Error('已取消上传')
 const active=pending.get(key)
 if(active)return active
 const request=(async()=>{
  const mime=image.slice(5,image.indexOf(';'))
  const found=qiniu?await imageRequest('/api/images/lookup',{hash,mime,cached}):null
  if(found===null&&!valid())throw Error('已取消上传')
  const url=new URL(found===null?await imageRequest('/api/images',{image}):found)
  if(url.protocol!=='https:')throw Error('图床没有返回 HTTPS 地址')
  if(cached!==url.href)await set(key,url.href).catch(()=>{})
  return url.href
 })()
 pending.set(key,request)
 try{return await request}finally{pending.delete(key)}
}

export function useImageUploads(editor:Editor,enabled:boolean,version:number){
 const urls=useRef(new Map<string,string>()).current
 const failures=useRef(new Map<string,string>()).current
 const [progress,report]=useState({done:0,total:0,failed:0,error:''})
 const [attempt,retry]=useState(0)
 useEffect(()=>{
  if(!enabled){failures.clear();urls.clear();report({done:0,total:0,failed:0,error:''});return}
  let current=true
  async function run(){
   const images=bodyImages(editor.view.dom)
   for(const map of [urls,failures])for(const src of map.keys())if(!images.has(src))map.delete(src)
   function update(){report({done:urls.size,total:images.size,failed:failures.size,error:failures.values().next().value||''})}
   update()
   for(const src of images){
    if(!current||editor.isDestroyed)return
    if(urls.has(src)||failures.has(src))continue
    try{
     const url=await uploadImage(src,()=>current&&!editor.isDestroyed)
     if(!current)return
     urls.set(src,url)
    }catch(err){
     if(!current)return
     failures.set(src,(err as Error).message)
    }
    update()
   }
  }
  const timer=setTimeout(run,350)
  return()=>{current=false;clearTimeout(timer)}
 },[enabled,editor,version,attempt])
 return {urls,progress,retry:()=>{failures.clear();retry(n=>n+1)}}
}
