import type {JSONContent} from '@tiptap/react'
import type {defaultCover} from './Panels'
import type {LocalPhoto,WritingDocument} from './contracts'
import {apiRequest,send,workspaceSignal} from './studioApi'

export type Draft={version?:number;autoUpload?:boolean;documents?:WritingDocument[];photos?:LocalPhoto[];writing?:string;id:string;title:string;doc:JSONContent;cover:typeof defaultCover;original:string;updated:number}
export type DraftSummary={id:string;title:string;version:number;updated:number;assetCount:number}
export const listDrafts=(offset=0)=>apiRequest<{items:DraftSummary[];more:boolean;total:number}>(`drafts?offset=${offset}`)
export const openDraft=(id:string)=>apiRequest<Draft>('drafts/'+id)
export const assetPath=/^\/api\/assets\/([a-f0-9-]{36})$/i
export const imageData=/data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}/gi
export async function uploadAsset(blob:Blob){
 const form=new FormData();form.set('file',blob)
 return (await apiRequest<{url:string}>('assets',{method:'POST',body:form})).url
}
// Inline legacy/component images are replaced on the saved copy only; original text is untouched.
export async function persistDraft(draft:Draft,version:{id:string;version:number}|null,cache:Map<string,string>){
 const signal=workspaceSignal()
 async function images(value:unknown,key=''):Promise<unknown>{
  if(typeof value==='string'&&!['text','original','writing','title','description','details','alt','caption','name'].includes(key)){
   let out=value
   for(const src of new Set(value.match(imageData)||[])){
    let url=cache.get(src)
    if(!url){const blob=await (await fetch(src)).blob();signal.throwIfAborted();url=await uploadAsset(blob);cache.set(src,url)}
    out=out.replaceAll(src,url)
   }
   return out
  }
  if(Array.isArray(value)){const out=[];for(const item of value)out.push(await images(item,key));return out}
  if(value&&typeof value==='object'){
   const out:Record<string,unknown>=Object.create(null)
   for(const [k,v] of Object.entries(value))out[k]=await images(v,k)
   return out
  }
  return value
 }
 const data=await images(draft) as Draft
 signal.throwIfAborted()
 return send<{id:string;version:number;updated:number}>(version?'drafts/'+version.id:'drafts',{...data,expectedVersion:version?.version},version?'PUT':'POST')
}
