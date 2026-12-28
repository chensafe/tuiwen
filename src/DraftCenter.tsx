import {useEffect,useState} from 'react'
import {ChevronRight,Download,ExternalLink,Feather,FilePlus,FileText,Images,LogOut,RefreshCw} from 'lucide-react'
import {Modal,notify} from './Panels'
import {assetPath,listDrafts,openDraft,type Draft,type DraftSummary} from './draftStorage'
import {renderMaterial} from './materials'
import {bodyImages} from './imageUploads'
import type {Identity} from './studioApi'

// Read actual image slots, not paths quoted in prompts, captions or source documents.
export function draftImages({doc,photos}:Pick<Draft,'doc'|'photos'>){
 const used=new Set<string>(),external=new Set<string>()
 function collect(src?:string|null){
  if(!src)return
  if(assetPath.test(src)||/^\/(?:team|class|campus)\.jpg$/.test(src))used.add(src)
  else if(/^https?:\/\//i.test(src))external.add(src)
 }
 function visit(node:Draft['doc']){
  if(node.type==='image')collect(node.attrs?.src)
  if(node.type==='material'&&node.attrs?.spec){
   const template=document.createElement('template')
   template.innerHTML=renderMaterial(node.attrs.spec,doc.attrs?.design?.primary,doc.attrs?.design?.fontSize)
   const root=document.createElement('div');root.append(template.content)
   bodyImages(root).forEach(collect)
   root.querySelectorAll('img').forEach(img=>collect(img.getAttribute('src')))
  }
  node.content?.forEach(visit)
 }
 visit(doc)
 const spare=new Set(photos?.map(photo=>photo.src).filter(src=>assetPath.test(src)&&!used.has(src)))
 return {used:[...used],spare:[...spare],external:[...external]}
}
function Gallery({label,images}:{label:string;images:string[]}){
 if(!images.length)return null
 return <section><h3>{label} · {images.length} 张</h3><div className="gallery-grid">{images.map((src,i)=><div key={src}>
  <a href={src} target="_blank" rel="noreferrer"><img src={src} loading="lazy" alt={`${label} ${i+1}，查看原图`}/></a>
  <a href={assetPath.test(src)?src+'?download=1':src} download><Download size={14}/>下载原图 {i+1}</a>
 </div>)}</div></section>
}
function DraftGallery({item,close}:{item:DraftSummary;close:()=>void}){
 const [images,setImages]=useState<ReturnType<typeof draftImages>>(),[error,setError]=useState('')
 useEffect(()=>{
  let active=true
  openDraft(item.id).then(d=>{if(active)setImages(draftImages(d))}).catch(err=>{if(active)setError(err.message)})
  return()=>{active=false}
 },[item.id])
 return <Modal title="图片素材" close={close}><div className="draft-gallery scroller stack">
  <p>{item.title||'未命名文稿'}</p>
  {error?<p role="alert">{error}</p>:!images?<p role="status">正在加载图片…</p>:<>
   <Gallery label="正文配图" images={images.used}/>
   {!images.used.length&&!images.external.length&&<p className="muted">这篇推文还没有使用图片。</p>}
   {!!images.external.length&&<section><h3>外链图片 · {images.external.length} 张</h3>{images.external.map((url,i)=><a key={url} href={url} target="_blank" rel="noreferrer"><ExternalLink size={14}/>打开原图 {i+1}</a>)}</section>}
   <Gallery label="备选素材（未采用）" images={images.spare}/>
  </>}
 </div></Modal>
}
const month=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long'})
const stamp=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
export function DraftCenter({identity,logout,visit}:{identity:Identity;logout:()=>Promise<void>;visit:(path:string)=>void}){
 const [items,setItems]=useState<DraftSummary[]>([]),[total,setTotal]=useState(0),[more,setMore]=useState(false)
 const [busy,setBusy]=useState(true),[error,setError]=useState(''),[selected,setSelected]=useState<DraftSummary>()
 async function refresh(offset=0){
  setBusy(true);setError('')
  try{
   const page=await listDrafts(offset)
   setItems(old=>offset?[...old,...page.items.filter(d=>!old.some(o=>o.id===d.id))]:page.items)
   setTotal(page.total);setMore(page.more)
  }catch(err){setError((err as Error).message)}finally{setBusy(false)}
 }
 useEffect(()=>{void refresh()},[])
 const groups=new Map<string,DraftSummary[]>()
 for(const item of items){
  const label=month.format(item.updated)
  if(!groups.has(label))groups.set(label,[])
  groups.get(label)!.push(item)
 }
 return <div className="draft-center">
  <header><div className="brand"><span><Feather size={22}/></span>青简</div><div className="spacer"/><span className="center-name">{identity.user.name}</span><button className="icon" title="退出登录" aria-label="退出登录" onClick={()=>void logout().catch(err=>notify(err.message))}><LogOut size={18}/></button></header>
  <main className="center-content">
   <div className="between"><div><h1>文稿中心</h1><p className="muted">{busy&&!items.length?'正在加载…':`共 ${total} 篇 · 按保存时间倒序`}</p></div>
    <div className="actions"><button className="icon" aria-label="刷新列表" title="刷新列表" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={16}/></button><button className="primary" onClick={()=>visit('/editor/new')}><FilePlus/>新建推文</button></div>
   </div>
   {error&&<p role="alert">{error} <button className="outline" onClick={()=>void refresh()}>重试</button></p>}
   {!error&&!busy&&!items.length&&<div className="center-empty"><FileText size={40}/><h2>还没有保存的推文</h2><p>点击「新建推文」开始写作，保存的文稿会按月份出现在这里。</p></div>}
   {[...groups].map(([label,rows])=><section key={label}><h2>{label}</h2><div className="draft-list">
    {rows.map(item=><article key={item.id}>
     <button className="draft-open" title={item.title} onClick={()=>visit('/editor/'+item.id)}><span className="draft-symbol"><FileText size={21}/></span><span><strong>{item.title.trim()||'未命名文稿'}</strong><small>最后保存于 {stamp.format(item.updated)}</small></span></button>
     <button className="plain draft-images" onClick={()=>setSelected(item)}><Images size={16}/>图片素材{item.assetCount>0&&` · ${item.assetCount}`}</button>
     <button className="outline draft-edit" onClick={()=>visit('/editor/'+item.id)}>继续编辑<ChevronRight size={14}/></button>
    </article>)}
   </div></section>)}
   {more&&<button className="outline center-more" disabled={busy} onClick={()=>void refresh(items.length)}>{busy?'加载中…':'加载更多文稿'}</button>}
  </main>
  {selected&&<DraftGallery item={selected} close={()=>setSelected(undefined)}/>}
 </div>
}
