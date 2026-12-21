import type {Editor} from '@tiptap/core'
import {NodeSelection} from '@tiptap/pm/state'
import {closeHistory} from '@tiptap/pm/history'
import {accent,editResult,omitMissing,type LocalPhoto,editActions} from './contracts'
import {fieldsOf,imageTextRaw,registry,type Material} from './materials'
import {extractImages} from './vendor/blocks/_utils'
import {selected} from './document'

export type EditAction=typeof editActions[number]
const words=new Set('title sub label no en author name role note date text unit to from sign seal badge foot explain answer year topic hint serial left right icon button done issue day month pros cons ask asker guest reply lead tag owner result offer cond perks was 标题 简介'.split(' '))
const styleKeys=new Set(['color','icon','seal'])
export function pictureSlots(key:string){
 const entry=registry.get(key)
 if(entry?.category!=='imagetext'&&!['jinshu/b-author-bio','jinshu/ec-price-compare','jinshu/ec-shop-card'].includes(key))return 0
 return extractImages(entry!.spec.raw).images.length
}
function fields(spec:Material,styleOnly:boolean){
 const entry=registry.get(spec.key)!
 if(entry.category==='gif'&&!entry.def?.variants)return []
 // Use the component definition, never arbitrary keys from imported article data.
 return fieldsOf(entry.spec).filter(f=>{
  if(f.key==='color'&&['doocs/QRCodeBlock','jinshu/img-double','jinshu/img-polaroid'].includes(spec.key))return false
  return styleOnly?styleKeys.has(f.key):words.has(f.key)||f.key==='color'
 })
}
export function editModes(spec:Material){
 const entry=registry.get(spec.key)
 if(!entry)return []
 const body=!!entry.spec.raw||!!spec.raw
 const canWrite=body||fields(spec,false).some(f=>!styleKeys.has(f.key))
 const canStyle=!!fields(spec,true).length
 return editActions.filter(mode=>mode==='仅调整样式'?canStyle:canWrite)
}
function format(spec:Material){
 switch(spec.key){
  case 'doocs/TableBlock':case 'doocs/InfoGrid':return `每行 ${spec.raw.split('\n')[0].split('|').length} 列，列用 | 分隔，保留表头和行序，不写 Markdown 分隔行`
  case 'doocs/BadgeGroup':return '每个标签之间用 | 分隔'
  case 'jinshu/b-stat-ledger':return '每行 数字及单位：指标'
  case 'jinshu/timeline':case 'jinshu/sv-timeline-stops':return '每行 时间：事件，时分用 ∶ 分隔'
  case 'jinshu/b-step-cards':case 'jinshu/b-checklist':return '每行一项，保留步骤顺序，不加编号'
  case 'jinshu/qx-faq-list':return '多组问答，每组两行，Q: 问题和 A: 回答'
  case 'jinshu/qx-choice-quiz':return '首行题干，另四行以 A: B: C: D: 开头'
  case 'jinshu/b-pros-cons':return '两组内容之间空一行'
 }
 if(registry.get(spec.key)?.category==='qa'||spec.key==='jinshu/svg-tap-reveal')return '第一行问题，空行后写回答'
 if(registry.get(spec.key)?.category==='title')return '单行短标题'
 return '保留原文分行方式和分隔符，图片由本地填入'
}
const unsafe=/!\[|data:image\/|https?:\/\/|<\/?[a-z][^>]*>|^:::/im
function safeText(text:string){return text.replace(/data:image\/[^\s)]+/ig,'').replace(/https?:\/\/[^\s)]+/ig,'')}
export function describeMaterial(spec:Material,action:EditAction,primary:string){
 const entry=registry.get(spec.key)!,{text,images}=extractImages(spec.raw)
 const sample=extractImages(entry.spec.raw)
 const slots=pictureSlots(spec.key)
 const fill=action==='按资料填充'&&sample.text===text
 const params=fields(spec,action==='仅调整样式').map(f=>{
  const value=spec.params[f.key]??''
  return {key:f.key,label:f.label,value:fill&&entry.spec.params[f.key]===value?'':safeText(value),options:f.options?.map(o=>o.value)}
 })
 return {name:entry.name,primary,params,format:format(spec),hasBody:!!(entry.spec.raw||spec.raw),
  text:fill?'':safeText(text),slots,
  captions:images.map((image,i)=>fill&&image.src===sample.images[i]?.src?'':safeText(image.alt))}
}
export function nearbyText(editor:Editor,title:string){
 const {index}=selected(editor),doc=editor.state.doc
 const lines=[title.slice(0,150)]
 for(let i=Math.max(0,index-2);i<=Math.min(doc.childCount-1,index+2);i++){
  if(i===index)continue
  const n=doc.child(i)
  const text=n.attrs.spec?extractImages(n.attrs.spec.raw).text:n.textContent
  if(text)lines.push((i<index?'前文：':'后文：')+text.slice(0,600))
 }
 return safeText(lines.join('\n'))
}
function checkText(spec:Material,text:string,fill:boolean){
 if(!text||unsafe.test(text)||omitMissing(text)!==text)throw Error('改写包含空白、占位或非纯文本内容，请重试。')
 const lines=text.split(/\r?\n/).map(l=>l.trim()).filter(Boolean)
 if(lines.some(l=>omitMissing(l)!==l))throw Error('改写包含占位文字，请重试。')
 const count=spec.raw.split('\n').filter(l=>l.trim()).length
 const key=spec.key,category=registry.get(key)?.category
 let valid=true
 if(key==='doocs/TableBlock'||key==='doocs/InfoGrid'){
  const cols=spec.raw.split('\n')[0].split('|').length
  const rows=lines.map(l=>l.replace(/^[|｜]|[|｜]$/g,'').split(/[|｜]/).map(c=>c.trim()))
  valid=(fill?rows.length>=2:rows.length===count)&&rows.every(row=>row.length===cols&&row.every(c=>c&&omitMissing(c)===c&&!/^:?-+:?$/.test(c)))
  text=rows.map(row=>row.join('|')).join('\n')
 }else if(key==='jinshu/qx-faq-list')valid=lines.length%2===0&&lines.every((l,i)=>i?/^(A|答)[:：]\s*\S/i.test(l):/^(Q|问)[:：]\s*\S/i.test(l))
 else if(key==='jinshu/qx-choice-quiz')valid=lines.length===5&&lines.slice(1).every((l,i)=>l.startsWith('ABCD'[i])&&/^[A-D][:：]\s*\S/.test(l))
 else if(category==='qa'||key==='jinshu/svg-tap-reveal'){
  valid=lines.length>=2
  text=lines[0]+'\n\n'+lines.slice(1).join('\n')
 }else if(category==='title')valid=lines.length===1&&text.length<=80
 else if(key==='jinshu/b-pros-cons')valid=/\n\s*\n/.test(text)
 else if(['jinshu/timeline','jinshu/sv-timeline-stops','jinshu/b-stat-ledger','jinshu/b-step-cards','jinshu/b-checklist'].includes(key)){
  valid=fill?lines.length>=2:lines.length===count
  if(key.includes('timeline')||key.endsWith('stat-ledger')){
   text=lines.map(l=>l.replace(/(\d)[:：](?=\d{2}[:：|｜])/g,'$1∶').replace(/[|｜]/,'：')).join('\n')
   valid=valid&&text.split('\n').every(l=>/^[^:：]+[:：]\s*\S/.test(l)&&(!key.endsWith('stat-ledger')||/\d/.test(l.split(/[:：]/)[0])))
  }
 }
 if(!valid)throw Error('改写未保留组件结构，请重试。要求：'+format(spec))
 return text
}
export function reviseMaterial(spec:Material,action:EditAction,result:unknown,photos:LocalPhoto[]=[]):Material{
 const patch=editResult.parse(result),styleOnly=action==='仅调整样式',fill=action==='按资料填充'
 const params={...spec.params},entry=registry.get(spec.key)!
 const {images,text}=extractImages(spec.raw),sample=extractImages(entry.spec.raw)
 if(fill&&text&&text===sample.text&&(!patch.text||patch.text===text))throw Error('未生成替换示例的正文，请补充改写要求。')
 for(const f of fields(spec,styleOnly)){
  if(fill&&text===sample.text&&params[f.key]&&params[f.key]===entry.spec.params[f.key]&&!styleKeys.has(f.key)&&f.key!=='no')params[f.key]=''
  const value=patch.params[f.key]
  if(value===undefined||unsafe.test(value)||omitMissing(value)!==value||/[\r\n]/.test(value))continue
  if(f.options){if(!f.options.some(o=>o.value===value))continue}
  else if(f.key==='color'){
   const color=accent.safeParse(value)
   if(color.success)params.color=color.data
   continue
  }
  if((['icon','seal'].includes(f.key)&&Array.from(value).length>4)||(spec.key==='jinshu/end-circle'&&f.key==='text'&&Array.from(value).length!==1))continue
  params[f.key]=value
 }
 let raw=spec.raw,plain=spec.plain
 const slots=pictureSlots(spec.key)
 const replacing=!styleOnly&&patch.photoIds.length>0
 if(replacing){
  if(patch.photoIds.length>slots||new Set(patch.photoIds).size!==patch.photoIds.length)throw Error('照片数量不符或重复，请重新选图。')
  patch.photoIds.forEach((id,i)=>{
   const photo=photos.find(p=>p.id===id)
   if(!photo)throw Error('未找到选中的照片，请重试。')
   images[i]={src:photo.src,alt:omitMissing(photo.description)}
  })
  for(let i=images.length-1;i>=patch.photoIds.length;i--)if(images[i].src===sample.images[i]?.src)images.splice(i,1)
 }
 if(!styleOnly&&(patch.text||replacing)&&(spec.raw||entry.spec.raw)){
  if(patch.text&&patch.text!==text&&/\[[^\]]+\]\([^)]+\)/.test(text))throw Error('该组件正文含链接，请手动修改正文，以免丢失链接。')
  if(images.length&&!slots&&patch.text)throw Error('该素材含内嵌图片，请仅调整样式或手动编辑。')
  const body=patch.text?checkText(spec,patch.text,fill):text
  raw=slots?imageTextRaw(images,body):body
  if(patch.text&&patch.text!==text)plain=true
 }
 if(raw===spec.raw&&Object.keys(params).every(k=>params[k]===spec.params[k]||fill&&!params[k]))throw Error('没有可应用的变化，请调整要求后重试。')
 return {...spec,raw,params,plain}
}
export function applyMaterialEdit(editor:Editor,doc:Editor['state']['doc'],pos:number,next:Material){
 if(editor.isDestroyed||editor.state.doc!==doc||selected(editor).pos!==pos)throw Error('原稿或选中组件已变化，请重新生成。')
 const node=doc.nodeAt(pos)!
 if(node.attrs.spec?.key!==next.key)throw Error('组件不匹配，请重新选择。')
 const tr=closeHistory(editor.state.tr).setNodeMarkup(pos,undefined,{...node.attrs,spec:next})
 editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc,pos)))
 editor.view.dispatch(closeHistory(editor.state.tr))
}
