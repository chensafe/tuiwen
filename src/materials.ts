import QRCode from 'qrcode'
import DOMPurify from 'dompurify'
import { blocks } from './vendor/blocks'
import { md } from './vendor/core/render'
import { escapeHtml as esc } from './vendor/core/render/attrs'
import { colorKit, isValidHex } from './vendor/core/color'
import { defaultAssetBase } from './vendor/core/assets'
import { BLOCK_CATEGORIES } from './vendor/core/types'
import { paramFields } from './vendor/core/blockSyntax'

export type Material = { key:string; raw:string; params:Record<string,string>; plain?:boolean }
export const categories = [...BLOCK_CATEGORIES, {id:'doocs',name:'扩展'}]
const extra = [
  ['MpProfile','公众号名片','人工智能创作坊',{简介:'分享校园里的 AI 新鲜事',账号:'campus_ai',头像:''}],
  ['QRCodeBlock','二维码','扫码了解更多',{链接:'https://mp.weixin.qq.com'}],
  ['AuthorBlock','作者信息','校园编辑部',{简介:'记录校园生活，分享青春故事',头像:''}],
  ['TipBlock','提示框','请提前十分钟到达活动现场。',{标题:'温馨提示'}],
  ['TableBlock','表格','时间 | 活动安排\n09:00 | 入场签到\n09:30 | 主题分享',{}],
  ['InfoGrid','信息网格','活动时间 | 12 月 18 日\n活动地点 | 创新实验室',{}],
  ['BadgeGroup','标签组','校园生活 | AI 创作 | 开放日',{}],
  ['Emoji','行内表情','🎓',{}],
] as const
export function localizeExample(s:string){return s.replace(/https:\/\/picsum\.photos\/seed\/([^/\s]+)\/\d+\/\d+/g,(_,seed:string)=>['/team.jpg','/campus.jpg','/class.jpg'][seed.length%3])}
export const catalog = [ ...blocks.map(b=>{
  const token=md.parse(localizeExample(b.example),{})[0]
  return {name:b.name,category:b.category as string,tags:b.tags,spec:{key:'jinshu/'+b.id,raw:token.meta.raw.trimEnd() as string,params:token.meta.params as Record<string,string>},def:b}
}), ...extra.map(([id,name,raw,params])=>({name,category:'doocs',tags:['Doocs'],spec:{key:'doocs/'+id,raw:raw as string,params:{...params} as Record<string,string>},def:undefined})) ]
export const registry=new Map(catalog.map(item=>[item.spec.key,item]))
export function fieldsOf(m:Material){
 const params=m.key==='jinshu/end-lines'?{text:'',...m.params}:m.params
 return paramFields(registry.get(m.key)?.def,params)
}
export function imageTextRaw(images:{alt:string;src:string}[],text:string){
 // Only trusted local image slots can introduce image syntax into the component.
 return [...images.map(({alt,src})=>`![${alt.replace(/[\]\r\n]/g,' ')}](${src})`),text.replaceAll('![','！[')].join('\n')
}
export function sanitize(html:string){return DOMPurify.sanitize(html,{ADD_TAGS:['animate','animatetransform','set'],ADD_ATTR:['begin','values','repeatCount','attributeName','fill','keyTimes','from','to','dur','calcMode'],FORBID_TAGS:['style','script','iframe','object','foreignObject','form','input']})}
function doocs(m:Material,c:string){
 const text=esc(m.raw), p=m.params
 const lines=text.split('\n').map(l=>l.split('|'))
 let body=''
 switch(m.key){
 case 'doocs/QRCodeBlock':{
  const qr=QRCode.create(p.链接 || ' '),size=qr.modules.size
  let path='';qr.modules.data.forEach((v,i)=>{if(v)path+=`M${i%size} ${Math.floor(i/size)}h1v1h-1z`})
  body=`<section style="text-align:center"><svg viewBox="-4 -4 ${size+8} ${size+8}" width="152" height="152" style="display:block;margin:auto;background:white"><path d="${path}" fill="#111"/></svg>${text}</section>`;break}
 case 'doocs/TableBlock':case 'doocs/InfoGrid':
  body=`<table style="width:100%;border-collapse:collapse">${lines.map((row,i)=>`<tr>${row.map((cell,j)=>`<td style="padding:8px;border:1px solid #ddd;${(m.key.endsWith('Grid')?j:i)===0?`background:${c};color:white`:''}">${cell}</td>`).join('')}</tr>`).join('')}</table>`;break
 case 'doocs/BadgeGroup':body=text.split('|').map(t=>`<span style="background:${c}16;color:${c};padding:4px 10px;border-radius:15px;margin:3px;display:inline-block">${t}</span>`).join('');break
 case 'doocs/TipBlock':body=`<section style="border-left:4px solid ${c};padding:15px;background:${c}0f"><strong style="color:${c}">${esc(p.标题)}</strong><br>${text}</section>`;break
 case 'doocs/Emoji':return text
 default:body=`<section style="padding:15px;text-align:center;border:1px solid #ddd;border-radius:10px">${p.头像?`<img style="display:block;margin:auto;width:56px;height:56px;border-radius:50%" src="${esc(p.头像)}">`:''}<b style="color:${c}">${text}</b><br>${esc(p.简介)} ${esc(p.账号||'')}</section>`
 }
 return `<section style="margin:1em 0">${body}</section>`
}
export function renderMaterial(m:Material,primary:string,fontSize:number){
 try{
 const entry=registry.get(m.key)
 if(!entry)return `<section data-failed="true" style="white-space:pre-wrap">${esc(m.raw)}</section>`
 const color=isValidHex(m.params.color||'')?'#'+m.params.color.replace(/^#/,''):primary
 const env={primary:color,fontSize,assetBase:defaultAssetBase()}
 const html=entry.def?entry.def.render({raw:m.raw,params:m.params,ctx:{color:colorKit(color),fontSize,asset:path=>env.assetBase+path,renderInline:s=>m.plain?esc(s):md.renderInline(s,env),render:s=>m.plain?esc(s).replace(/\n+/g,'<br>'):md.render(s,env)}}):doocs(m,color)
 return sanitize(html)
 }catch{return '<section data-failed="true">组件渲染失败，请检查素材参数</section>'}
}
