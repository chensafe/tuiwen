import {NodeSelection} from '@tiptap/pm/state'
import {MaterialEdit,type EditResources} from './MaterialEdit'
import {ContentFields} from './ContentFields'
import {useEffect,useRef,useState,type ReactNode} from 'react'
import {ArrowDown,ArrowUp,Check,ChevronRight,Download,Plus,Search,Trash2,Upload,X} from 'lucide-react'
import type {Editor,JSONContent} from '@tiptap/core'
import {catalog,categories,fieldsOf,registry,renderMaterial,type Material} from './materials'
import {styleFor,templates,themes,type ArticleStyle} from './themes'
import {exportBody,focusBlock,materialNode,move,selected,setDesign} from './document'
import {coverLayouts,renderCover,getCoverLayout,type CoverSizeId} from './vendor/core/cover'
import {create} from 'zustand'
import {uploadImage} from './imageUploads'
import {assetPath} from './draftStorage'
import {workspaceSignal} from './studioApi'
export const useUI=create<{msg:string;notify:(msg:string)=>void}>(set=>({msg:'',notify:msg=>set({msg})}))
export const notify=useUI.getState().notify
export function Toast(){const msg=useUI(s=>s.msg);useEffect(()=>{if(msg){const timer=setTimeout(()=>notify(''),3600);return()=>clearTimeout(timer)}},[msg]);return msg?<div role="status" className="toast">{msg}</div>:null}
export function IconBtn({name,children,onClick,active=false,disabled=false}:{name:string;children:ReactNode;onClick:()=>void;active?:boolean;disabled?:boolean}){return <button aria-label={name} title={name} disabled={disabled} className={'icon '+(active?'on':'')} onMouseDown={ev=>ev.preventDefault()} onClick={onClick}>{children}</button>}
export function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}){const ref=useRef<HTMLDialogElement>(null);useEffect(()=>{const dialog=ref.current,signal=workspaceSignal();dialog?.showModal();const hide=()=>dialog?.close();signal.addEventListener('abort',hide);return()=>{hide();signal.removeEventListener('abort',hide)}},[]);return <dialog ref={ref} onCancel={close} onClick={ev=>{if(ev.target===ev.currentTarget)close()}}><div className="modal"><div className="between"><h2>{title}</h2><IconBtn name="关闭" onClick={close}><X/></IconBtn></div>{children}</div></dialog>}
export {post} from './studioApi'
export function insert(e:Editor,node:JSONContent,index=selected(e).index){const current=e.state.doc.child(index);const replace=current.type.name==='paragraph'&&!current.content.size;let pos=0;for(let i=0;i<index;i++)pos+=e.state.doc.child(i).nodeSize
 if(!replace)pos+=current.nodeSize
 const tr=e.state.tr.replaceWith(pos,replace?pos+current.nodeSize:pos,e.schema.nodeFromJSON(node));e.view.dispatch(tr);focusBlock(e,replace?index:index+1)}
export function insertSpec(e:Editor,spec:Material,index?:number){if(spec.key==='doocs/Emoji')e.chain().focus().insertContent(spec.raw).run();else insert(e,materialNode(spec),index)}
function Sample({item,primary,onClick}:{item:typeof catalog[number];primary:string;onClick:()=>void}){
 const ref=useRef<HTMLButtonElement>(null);const [seen,setSeen]=useState(false)
 useEffect(()=>{const io=new IntersectionObserver(([entry])=>{if(entry.isIntersecting){setSeen(true);io.disconnect()}},{rootMargin:'120px'});io.observe(ref.current!);return()=>io.disconnect()},[])
 return <button ref={ref} className="sample" draggable onDragStart={ev=>ev.dataTransfer.setData('studio-material',item.spec.key)} onClick={onClick} aria-label={'插入'+item.name}>
 <div className="sampleArt">{seen&&<div className="mini" dangerouslySetInnerHTML={{__html:renderMaterial(item.spec,primary,15)}}/>}</div><div className="between sampleLabel">{item.name}<Plus size={15}/></div></button>
}
export function Library({editor:e,s}:{editor:Editor;s:ArticleStyle}){
 const [cat,setCat]=useState('title'),[q,setQ]=useState('');const items=catalog.filter(x=>q.trim()?[x.name,...x.tags,x.spec.key].join(' ').toLowerCase().includes(q.trim().toLowerCase()):!cat||x.category===cat)
 return <><div className="panelHead"><h2>素材库 <small>{catalog.length}</small></h2><label className="search"><Search size={16}/><input aria-label="搜索素材" placeholder="搜索素材名称、标签" value={q} onChange={ev=>setQ(ev.target.value)}/>{q&&<button onClick={()=>setQ('')}><X size={14}/></button>}</label><div className="cats">{[{id:'',name:'全部'},...categories].map(c=><button key={c.id} className={cat===c.id&&!q?'on':''} onClick={()=>{setQ('');setCat(c.id)}}>{c.name}</button>)}</div></div>
 <div className="scroller samples" key={q+cat}><div className="between muted">{q?'搜索结果':categories.find(c=>c.id===cat)?.name||'全部'} · {items.length}<span>点击或拖入画布</span></div>{items.map(x=><Sample key={x.spec.key} item={x} primary={s.primary} onClick={()=>insertSpec(e,x.spec)}/>)}{!items.length&&<p>没有找到匹配的素材</p>}</div></>
}
export function Templates({editor:e,s,newSample}:{editor:Editor;s:ArticleStyle;newSample:(id:string)=>void}){
 const [proposal,setProposal]=useState<ReturnType<typeof preview>|null>(null)
 function preview(t:typeof templates[number]){
  const doc=e.state.doc,style=styleFor(t.id,s)
  const counts={heading:0,paragraph:0,image:0,material:0},other:number[]=[]
  doc.forEach((node,_,index)=>{
   const role=node.type.name
   if(role==='heading'||role==='paragraph'||role==='image'||role==='material')counts[role]++
   else other.push(index+1)
  })
  return {name:t.name,doc,style,html:exportBody(e,style).html,counts,other}
 }
 function apply(){
  if(!proposal)return
  setProposal(null)
  if(e.state.doc!==proposal.doc){notify('文稿已更改，请重新预览');return}
  setDesign(e,proposal.style)
  notify('版式已应用，可撤销')
 }
 return <>
 <div className="scroller pane"><h2>整篇模板 <small>{templates.length}</small></h2>{templates.map((t,i)=><div key={t.id} className={'template '+(s.templateId===t.id?'chosen':'')}><div className="art" style={{backgroundImage:`linear-gradient(100deg,#101b28ab,transparent),url(/${['team','campus','class'][i%3]}.jpg)`}}><strong>{t.name}</strong></div><p>{t.description}</p><div className="between"><button onClick={()=>newSample(t.id)}>新建示例</button><button className="link" onClick={()=>setProposal(preview(t))}>预览并套用 <ChevronRight size={14}/></button></div></div>)}</div>
 {proposal&&<Modal title={'预览版式 · '+proposal.name} close={()=>setProposal(null)}>
  <p className="muted">{proposal.counts.heading} 个标题 · {proposal.counts.paragraph} 个段落 · {proposal.counts.image} 张图片 · {proposal.counts.material} 个素材块</p>
  <div className="phone scroller" style={{width:375}}>
   {proposal.other.length>0&&<p className="muted">第 {proposal.other.join('、')} 块没有对应版式，保留原结构。</p>}
   <div dangerouslySetInnerHTML={{__html:proposal.html}}/>
  </div>
  <div className="between" style={{margin:'16px 0 0'}}><button className="outline" onClick={()=>setProposal(null)}>取消</button><button className="primary" onClick={apply}>确认套用</button></div>
 </Modal>}
 </>
}
export const defaultCover={layout:'minimal',title:'',subtitle:'',badge:'校园速递',size:'cover' as CoverSizeId}
export function Covers({value,onChange,s,title}:{value:typeof defaultCover;onChange:(c:typeof defaultCover)=>void;s:ArticleStyle;title:string}){
 const ref=useRef<HTMLCanvasElement>(null);const patch=(p:Partial<typeof value>)=>onChange({...value,...p})
 useEffect(()=>{renderCover(ref.current!,{layout:getCoverLayout(value.layout),size:value.size,text:value,primary:s.primary})},[value,s.primary])
 return <div className="pane scroller stack"><h2>封面设计</h2><canvas ref={ref} style={{width:'100%'}}/><div className="seg">{(['cover','square'] as const).map((size,i)=><button key={size} className={size===value.size?'on':''} onClick={()=>patch({size})}>{['头条封面','分享小图'][i]}</button>)}</div><div className="cats">{coverLayouts.map(l=><button key={l.id} className={value.layout===l.id?'on':''} onClick={()=>patch({layout:l.id})}>{l.name}</button>)}</div><button className="link" onClick={()=>patch({title})}>使用文章标题</button>{(['title','subtitle','badge'] as const).map((k,i)=><label key={k}>{['主标题','副标题','角标'][i]}<input className="field" value={value[k]} onChange={ev=>patch({[k]:ev.target.value})}/></label>)}<button className="primary" onClick={()=>{const a=document.createElement('a');a.download=`封面-${value.size}.png`;a.href=ref.current!.toDataURL();a.click()}}><Download/>导出 PNG</button></div>
}
const swatches=['#167963','#2961b5','#7953ba','#d45a77','#bd413b','#d28427','#25374b']
function Range({title,value,min,max,step=1,change}:{title:string;value:number;min:number;max:number;step?:number;change:(n:number)=>void}){return <label className="range"><div className="between">{title}<span>{value}{step===1?' px':''}</span></div><input type="range" value={value} min={min} max={max} step={step} onChange={ev=>change(+ev.target.value)}/></label>}
export function Inspector({editor:e,s,resources,replaceImage}:{editor:Editor;s:ArticleStyle;resources:EditResources;replaceImage:()=>void}){
 const {index,node,pos,end}=selected(e);const spec:Material|undefined=node.attrs.spec;const [local,setLocal]=useState(false);const [more,setMore]=useState(false)
 const global=(patch:Partial<ArticleStyle>)=>setDesign(e,patch)
 const attr=(attrs:Record<string,unknown>)=>{const tr=e.state.tr.setNodeMarkup(pos,undefined,{...node.attrs,...attrs});if(node.isAtom)tr.setSelection(NodeSelection.create(tr.doc,pos));e.view.dispatch(tr)}
 const edit=(patch:Partial<Material>)=>attr({spec:{...spec,...patch}})
 const [globalAt,chooseGlobal]=useState<number|null>(null)
 const block=local||((!!spec||node.type.name==='image')&&globalAt!==index)
 return <aside className="inspector scroller"><div className="seg"><button className={!block?'on':''} onClick={()=>{setLocal(false);chooseGlobal(index)}}>全局样式</button><button className={block?'on':''} onClick={()=>{chooseGlobal(null);setLocal(true)}}>当前组件</button></div>
 {block?<div className="stack"><div className="between"><h3>{spec?registry.get(spec.key)?.name:node.type.name==='image'?'图片设置':'段落设置'}</h3><small>第 {index+1} 块</small></div>
 {spec?<><MaterialEdit key={index+spec.key} editor={e} spec={spec} resources={resources}/><ContentFields spec={spec} change={raw=>edit({raw})}/>{fieldsOf(spec).map(f=><label key={f.key}>{f.label}{f.options?<select className="field" value={spec.params[f.key]} onChange={ev=>edit({params:{...spec.params,[f.key]:ev.target.value}})}>{f.options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:<input className="field" value={spec.params[f.key]??''} placeholder={f.placeholder||'默认'} onChange={ev=>edit({params:{...spec.params,[f.key]:ev.target.value}})}/>}</label>)}</>:node.type.name==='image'?<><button className="outline" onClick={replaceImage}>替换图片</button><label>图片说明<input className="field" value={node.attrs.caption||''} onChange={ev=>attr({caption:ev.target.value,alt:ev.target.value})}/></label><label>公开图片地址<input className="field" type="url" placeholder="粘贴 https:// 地址并回车" key={node.attrs.id} defaultValue={node.attrs.src.startsWith('https:')?node.attrs.src:''} onKeyDown={ev=>{if(ev.key==='Enter'&&ev.currentTarget.value.startsWith('https://'))attr({src:ev.currentTarget.value})}}/></label>{(node.attrs.src.startsWith('data:')||assetPath.test(node.attrs.src))&&<button className="outline" onClick={async()=>{try{const url=await uploadImage(node.attrs.src);if(!e.isDestroyed&&e.state.doc.nodeAt(pos)===node)notify(`图片已转存，原图已保留：${url}`);else notify('图片已变动，请重新上传')}catch(err){notify((err as Error).message)}}}><Upload/>确认上传至图床</button>}</>:<><Range title="段后距离" value={node.attrs.spacing??s.gap} min={0} max={40} change={spacing=>attr({spacing})}/><Range title="行距" value={node.attrs.leading??s.line} min={1} max={3} step={.05} change={leading=>attr({leading})}/></>}
 <div className="actions"><IconBtn name="上移" disabled={!index} onClick={()=>move(e,index,index-1)}><ArrowUp/></IconBtn><IconBtn name="下移" disabled={index===e.state.doc.childCount-1} onClick={()=>move(e,index,index+1)}><ArrowDown/></IconBtn><IconBtn name="删除当前块" onClick={()=>e.commands.deleteRange({from:pos,to:end})}><Trash2/></IconBtn><button className="link" onClick={()=>insert(e,{type:'paragraph'})}>插入段落</button></div></div>:<>
 <section><div className="between"><h3>文章主题</h3><button className="muted" onClick={()=>setMore(!more)}>{more?'收起':'全部 11'} <ChevronRight size={13}/></button></div><div className="themes">{(more?themes:themes.slice(0,6)).map((t,i)=><button key={t.id} className={s.theme===t.id?'current':''} onClick={()=>global({theme:t.id,primary:t.defaults.primary,templateId:''})}><div style={{color:['#20795d','#426bc1','#59933b','#946b41','#4f5269','#b66182'][i]||t.defaults.primary,background:['#e5f3ec','#e8f0ff','#f0f5e1','#f8f0df','#e9ebf2','#faeaf0'][i]||'#f2f3f6',fontFamily:i===3?'serif':'inherit'}}>Aa{s.theme===t.id&&<Check size={13}/>}</div>{t.name}</button>)}</div></section>
 <section><h3>主题色</h3><div className="swatches">{swatches.map(c=><button key={c} title={c} style={{background:c}} onClick={()=>global({primary:c})}>{s.primary===c&&<Check size={14}/>}</button>)}<label><Plus size={15}/><input type="color" aria-label="自定义颜色" value={s.primary} onChange={ev=>global({primary:ev.target.value})}/></label></div></section>
 <section className="stack"><h3>正文排版</h3><label className="between">字体<select value={s.font} onChange={ev=>global({font:ev.target.value})}><option value="system-ui">系统默认</option><option value="Microsoft YaHei">微软雅黑</option><option value="SimSun">宋体</option><option value="KaiTi">楷体</option></select></label><Range title="字号" value={s.fontSize} min={12} max={24} change={fontSize=>global({fontSize})}/><Range title="行距" value={s.line} min={1.2} max={2.5} step={.05} change={line=>global({line})}/><Range title="段间距" value={s.gap} min={0} max={36} change={gap=>global({gap})}/></section></>}
 </aside>
}
