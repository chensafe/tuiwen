/** 复制前把本地、内网和 data 图片转存为公众号可抓取的公开地址。 */
import {addressProblem} from './lint'

const DATA_IMAGE_RE=/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i
const CSS_URL_RE=/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi

export type ImageUploader=(dataUrl:string)=>Promise<string>
export type PreparedRichText={html:string;uploaded:number;unresolved:string[]}

function blobToDataUrl(blob:Blob):Promise<string>{
 return new Promise((resolve,reject)=>{
  const reader=new FileReader()
  reader.onload=()=>resolve(String(reader.result))
  reader.onerror=()=>reject(reader.error||new Error('无法读取图片'))
  reader.readAsDataURL(blob)
 })
}

async function toDataUrl(src:string):Promise<string>{
 if(DATA_IMAGE_RE.test(src))return src
 const response=await fetch(src,{credentials:'same-origin'})
 if(!response.ok)throw Error(`图片请求失败（${response.status}）`)
 const blob=await response.blob()
 const data=await blobToDataUrl(blob)
 if(!DATA_IMAGE_RE.test(data))throw Error('图片格式不受支持')
 return data
}

/**
 * 复制富文本前处理图片：同一地址只转存一次，并覆盖 img、SVG image 和内联背景图。
 * 失败的图片不会被伪装成成功，调用方可据此阻止复制并提示用户。
 */
export async function prepareRichTextForCopy(html:string,upload:ImageUploader,isPrivate?:(src:string)=>boolean):Promise<PreparedRichText>{
 const root=document.createElement('div')
 root.innerHTML=html
 const cache=new Map<string,Promise<string|null>>()
 const unresolved:string[]=[]
 let uploaded=0
 async function replace(src:string):Promise<string|null>{
  const problem=addressProblem(src)
  if(!problem)return src
  if(cache.has(src))return cache.get(src)!
  const task=(async()=>{
   try{
    const publicUrl=await upload(isPrivate?.(src)?src:await toDataUrl(src))
    if(!/^https?:\/\//i.test(publicUrl))throw Error('图床没有返回公开地址')
    uploaded++
    return publicUrl
   }catch{
    unresolved.push(src)
    return null
   }
  })()
  cache.set(src,task)
  return task
 }
 async function replaceStyle(style:string):Promise<string>{
  const matches=[...style.matchAll(CSS_URL_RE)]
  let out=style
  for(let i=matches.length-1;i>=0;i--){
   const match=matches[i],src=match[2]
   const next=await replace(src)
   if(!next)continue
   const start=match.index!+match[0].indexOf(src)
   out=out.slice(0,start)+next+out.slice(start+src.length)
  }
  return out
 }
 const resources:[Element,string][]=[]
 root.querySelectorAll('img').forEach(el=>resources.push([el,'src']))
 root.querySelectorAll('image').forEach(el=>{
  if(el.hasAttribute('href'))resources.push([el,'href'])
  if(el.hasAttribute('xlink:href'))resources.push([el,'xlink:href'])
 })
 for(const el of Array.from(root.querySelectorAll<HTMLElement>('[style]'))){
  const style=el.getAttribute('style')!
  const next=await replaceStyle(style)
  if(next!==style)el.setAttribute('style',next)
 }
 for(const [el,attr] of resources){
  const src=el.getAttribute(attr)
  if(!src)continue
  const next=await replace(src)
  if(next)el.setAttribute(attr,next)
 }
 return {html:root.innerHTML,uploaded,unresolved:[...new Set(unresolved)]}
}

/** 以富文本形式写入剪贴板，粘贴到公众号后台即可保留样式 */
export async function copyRichText(html: string, text: string): Promise<void> {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        }),
      ])
      return
    } catch {
      // 回退到 execCommand
    }
  }
  const box = document.createElement('div')
  box.contentEditable = 'true'
  box.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;'
  if(html)box.innerHTML=html
  else box.textContent=text
  const target=document.querySelector('dialog[open]')||document.body
  target.append(box)
  const range = document.createRange()
  range.selectNodeContents(box)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
  try {
    if (!document.execCommand('copy')) throw new Error('复制失败，请检查浏览器剪贴板权限')
  } finally {
    sel?.removeAllRanges()
    box.remove()
  }
}

export const safeName = (s: string) => s.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || 'article'

export function downloadFile(filename: string, content: string, type = 'text/plain') {
  downloadBlob(filename, new Blob([content], { type: `${type};charset=utf-8` }))
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
