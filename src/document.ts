import {Node,Extension,generateJSON,type JSONContent,type Editor} from '@tiptap/core'
import {NodeSelection,Selection} from '@tiptap/pm/state'
import Heading from '@tiptap/extension-heading'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import {TextStyleKit} from '@tiptap/extension-text-style'
import TextAlign from '@tiptap/extension-text-align'
import UniqueID from '@tiptap/extension-unique-id'
import {findBlocks} from './vendor/core/blockSyntax'
import {md} from './vendor/core/render'
import {defaultAssetBase} from './vendor/core/assets'
import {inlineCss} from './vendor/core/render/inline'
import {lintHtml} from './vendor/core/lint'
import {bodyImages} from './imageUploads'
import {assetPath} from './draftStorage'
import {initialStyle,sheet,type ArticleStyle} from './themes'
import {registry,renderMaterial,sanitize,type Material} from './materials'
import {verifyLayout} from './contracts'
import type {Node as DocNode} from '@tiptap/pm/model'

const heading=Heading.extend({renderHTML({node,HTMLAttributes}){const tag=`h${node.attrs.level}`;return [tag,HTMLAttributes,['span',{class:`wx-${tag}-prefix`,contenteditable:'false'}],['span',{class:`wx-${tag}-content`},0],['span',{class:`wx-${tag}-suffix`,contenteditable:'false'}]]}})
const root=Node.create({name:'doc',topNode:true,content:'block+',addAttributes:()=>({design:{default:initialStyle}})})
const material=Node.create({name:'material',group:'block',atom:true,draggable:true,
 addAttributes:()=>({spec:{default:null,rendered:false}}),renderHTML:()=>['section'],
 addNodeView:()=>({node,editor})=>{
 const dom=document.createElement('section');dom.className='component';dom.contentEditable='false'
 let design:ArticleStyle
 function paint(){design=editor.state.doc.attrs.design;dom.innerHTML=renderMaterial(node.attrs.spec,design.primary,design.fontSize)}
 const refresh=()=>{if(design!==editor.state.doc.attrs.design)paint()}
 paint();editor.on('transaction',refresh)
 return {dom,update(next){if(next.type!==node.type)return false;node=next;paint();return true},destroy(){editor.off('transaction',refresh)}}
 }})
const figure=Image.extend({
 addAttributes(){return {...this.parent?.(),caption:{default:'',rendered:false}}},
 addNodeView:()=>({node})=>{
 const dom=document.createElement('figure'),img=document.createElement('img'),caption=document.createElement('figcaption')
 dom.append(img,caption);dom.contentEditable='false'
 function paint(){img.src=node.attrs.src;img.alt=node.attrs.alt||'';caption.textContent=node.attrs.caption;caption.hidden=!node.attrs.caption}
 paint();return {dom,update(next){if(next.type!==node.type)return false;node=next;paint();return true}}
 }
}).configure({allowBase64:true})
const formatting=Extension.create({name:'formatting',addGlobalAttributes:()=>[
 {types:['paragraph','heading','image'],attributes:{spacing:{default:null,renderHTML:a=>a.spacing==null?{}:{style:`margin-bottom:${a.spacing}px`}},leading:{default:null,renderHTML:a=>a.leading?{style:`line-height:${a.leading}`}:{}}}},
 {types:['paragraph'],attributes:{caption:{default:false,renderHTML:a=>a.caption?{class:'caption'}:{class:'wx-p'}}}},
 {types:['heading'],attributes:{levelClass:{default:null,renderHTML:a=>({class:`wx-h${a.level}`})}}},
 {types:['bold','strong'],attributes:{wx:{default:null,renderHTML:()=>({class:'wx-strong'})}}}
]})
export const extensions=[root,heading,StarterKit.configure({heading:false,document:false,link:{openOnClick:false},trailingNode:false}),figure,TextStyleKit,TextAlign.configure({types:['heading','paragraph']}),formatting,material,UniqueID.configure({types:['paragraph','heading','image','material','bulletList','orderedList','blockquote','codeBlock','horizontalRule']})]
export const paragraph=(text:string,caption=false):JSONContent=>({type:'paragraph',attrs:{caption},content:text?[{type:'text',text}]:[]})
export const materialNode=(spec:Material)=>({type:'material',attrs:{spec}})
export function parseArticle(src:string,markdown=true,unrecognized?:Set<string>):JSONContent[]{
 if(!markdown)return src.replace(/\r\n?/g,'\n').split('\n').map(x=>paragraph(x))
 const lines=src.replace(/\r\n?/g,'\n').split('\n')
 const content:JSONContent[]=[]
 function prose(a:number,b:number){const text=lines.slice(a,b).join('\n');if(!text.trim())return
 const html=sanitize(md.render(text,{primary:initialStyle.primary,fontSize:16,assetBase:defaultAssetBase()}))
 const doc=new DOMParser().parseFromString(html,'text/html')
 for(const el of doc.querySelectorAll('.wx-figcaption'))el.remove()
 for(const p of doc.querySelectorAll('p'))if(p.children.length===1&&p.firstElementChild?.tagName==='IMG'&&!p.textContent?.trim())p.replaceWith(p.firstElementChild)
 const nodes:JSONContent[]=generateJSON(doc.body.innerHTML,extensions).content||[]
 for(const n of nodes){if(n.type==='image')n.attrs={...n.attrs,caption:n.attrs?.alt||''};content.push(n)} }
 let start=0
 const blocks=findBlocks(lines.join('\n'))
 for(let i=0;i<blocks.length;i++){
  const block=blocks[i]
  if(block.depth!==0)continue
  prose(start,block.openLine-1)
  let fallback=false
  for(let j=i;j<blocks.length&&blocks[j].openLine<=block.endLine;j++){
   const part=blocks[j]
   if(!part.closeLine||!registry.has('jinshu/'+part.id)){
    fallback=true
    unrecognized?.add(part.id)
   }
  }
  if(fallback)content.push(...lines.slice(block.openLine-1,block.endLine).map(line=>paragraph(line)))
  else content.push(materialNode({key:'jinshu/'+block.id,params:block.params,raw:lines.slice(block.openLine,block.endLine-1).join('\n')}))
  start=block.endLine
 }
 prose(start,lines.length);return content.length?content:[paragraph('')]
}
export function selected(e:Editor){const {$from}=e.state.selection;const index=Math.min($from.index(0),e.state.doc.childCount-1);return at(e,index)}
export function at(e:Editor,index:number){let pos=0;const d=e.state.doc;for(let i=0;i<index;i++)pos+=d.child(i).nodeSize;const node=d.child(index);return {index,pos,node,end:pos+node.nodeSize}}
export function focusBlock(e:Editor,i:number){const {node,pos}=at(e,i);const tr=e.state.tr;tr.setSelection(node.isAtom?NodeSelection.create(tr.doc,pos):Selection.near(tr.doc.resolve(pos+1)));e.view.dispatch(tr.scrollIntoView());e.view.focus()}
export function move(e:Editor,from:number,to:number){if(to<0||to>=e.state.doc.childCount||from===to)return
 const {pos,end,node}=at(e,from),other=at(e,to);const tr=e.state.tr.delete(pos,end);tr.insert(from<to?other.end-node.nodeSize:other.pos,node);e.view.dispatch(tr);focusBlock(e,to)}
export function setDesign(e:Editor,patch:Partial<ArticleStyle>){e.view.dispatch(e.state.tr.setDocAttribute('design',{...e.state.doc.attrs.design,...patch}))}
export function layoutSource(doc:DocNode){
 const blocks:{id:string;text:string}[]=[]
 doc.forEach(n=>{
  if((n.type.name==='paragraph'||n.type.name==='heading')&&!n.attrs.caption&&n.textContent)blocks.push({id:n.attrs.id,text:n.textContent})
 })
 return blocks
}
export function applyLayout(e:Editor,source:DocNode,result:unknown){
 if(e.state.doc!==source)throw Error('原稿已更新，请重新生成建议')
 const {blocks}=verifyLayout(layoutSource(source),result)
 const roles=new Map(blocks.map(b=>[b.id,b.role]))
 const tr=e.state.tr
 source.forEach((n,pos)=>{
  const role=roles.get(n.attrs.id)
  if(!role||n.type.name===role||n.attrs.caption||!n.textContent||!['paragraph','heading'].includes(n.type.name))return
  const {id,textAlign,spacing,leading}=n.attrs
  const attrs={id,textAlign,spacing,leading}
  tr.setNodeMarkup(pos,e.schema.nodes[role],role==='heading'?{...attrs,level:2}:attrs)
 })
 source.forEach((n,_,i)=>{
  const next=tr.doc.child(i)
  if(!n.eq(next)&&(!roles.has(n.attrs.id)||n.attrs.id!==next.attrs.id||!n.content.eq(next.content)))throw Error(`第 ${i+1} 块与原稿不一致，已取消排版`)
 })
 if(tr.docChanged)e.view.dispatch(tr)
 return tr.docChanged
}
export function exportBody(e:Editor,style:ArticleStyle=e.state.doc.attrs.design,urls?:ReadonlyMap<string,string>){
 const wrap=document.createElement('section');wrap.className='wx-root'
 const issues:{index:number,message:string}[]=[]
 e.state.doc.forEach((node,pos,i)=>{
 const el=e.view.nodeDOM(pos) as HTMLElement;const copy=el.cloneNode(true) as HTMLElement
 if(node.type.name==='material'&&style!==e.state.doc.attrs.design)copy.innerHTML=renderMaterial(node.attrs.spec,style.primary,style.fontSize)
 copy.querySelectorAll('.ProseMirror-trailingBreak,.ProseMirror-separator').forEach(x=>x.remove());if(copy.tagName==='P'&&!copy.childNodes.length)copy.append(document.createElement('br'))
 if(el.scrollWidth>el.clientWidth+2&&el.clientWidth)issues.push({index:i,message:'内容超出画布，请缩小图片或改为单列'})
 if(copy.querySelector('[data-failed]'))issues.push({index:i,message:'素材无法渲染，请修改参数'})
 if(node.type.name==='paragraph'&&!node.attrs.caption&&node.attrs.spacing!=null&&node.attrs.spacing!==style.gap)issues.push({index:i,message:'段间距与全局值不一致，请确认'})
 if(node.type.name==='paragraph'&&node.childCount&&node.firstChild?.marks.some(m=>m.attrs.fontSize&&m.attrs.fontSize!==style.fontSize+'px'))issues.push({index:i,message:'字号与全局值不一致，请确认'})
 wrap.append(copy)
 })
 inlineCss(wrap,sheet(style))
 if(urls?.size)bodyImages(wrap,urls)
 for(const el of [wrap,...wrap.querySelectorAll('*')]){
  for(const a of [...el.attributes])if(/^(class|id|contenteditable|draggable|tabindex|data-.*)$/i.test(a.name))el.removeAttribute(a.name)
  // Keep private asset paths recognizable by the copy workflow, even on a named intranet host.
  if(el instanceof HTMLImageElement&&el.src&&!assetPath.test(el.getAttribute('src')||''))el.src=el.src
 }
 const text=[...wrap.children].map(n=>n.textContent).join('\n')
 ;[...wrap.children].forEach((child,index)=>{for(const issue of lintHtml(child.outerHTML))issues.push({index,message:issue.message})})
 return {html:sanitize(wrap.outerHTML),text,issues}
}
