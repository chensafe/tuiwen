import {AISettings} from './AISettings'
import {createRoot} from 'react-dom/client'
import {useEffect,useRef,useState,type DragEvent} from 'react'
import {EditorContent,useEditor,type JSONContent,type Editor} from '@tiptap/react'
import {Feather,Layers,LayoutTemplate,Sparkles,Image as Photo,FolderOpen,FileInput,Undo2,Redo2,CheckCheck,ClipboardCheck,Smartphone,Copy,Bold,Italic,Underline,AlignLeft,AlignCenter,AlignRight,List,Quote,RemoveFormatting,GripVertical,Plus,PanelRight,FilePlus,Upload,ArrowUp,ArrowDown,Trash2,LogOut,ArrowLeft} from 'lucide-react'
import {Library,Templates,IconBtn,Inspector,Covers,defaultCover,Modal,Toast,notify,post,insert,insertSpec} from './Panels'
import {extensions,parseArticle,selected,move,focusBlock,paragraph,applyLayout,layoutSource,exportBody} from './document'
import {registry,sanitize,localizeExample} from './materials'
import {scoped,sheet,exampleTitle,initialStyle,templates,styleFor,type ArticleStyle} from './themes'
import {copyRichText,downloadFile,prepareRichTextForCopy} from './vendor/core/clipboard'
import {verifyLayout,type LocalPhoto,type WritingDocument,type Review} from './contracts'
import {WritingMaterials,MaterialReview,readMaterials,draftRequest,usePhotoRecognition} from './WritingMaterials'
import {scenes,instruction,buildPrompt} from './prompts'
import {composeArticle} from './composeArticle'
import {useImageUploads,uploadImage} from './imageUploads'
import {DraftCenter} from './DraftCenter'
import {WorkspaceGate} from './WorkspaceGate'
import {ApiError,imageSettings,workspaceSignal,type Identity} from './studioApi'
import {assetPath,listDrafts,openDraft,persistDraft,uploadAsset,type Draft,type DraftSummary} from './draftStorage'
import './styles.css'
import './draftCenter.css'

function id(){return typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'?crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2)}
function draft(title:string,content:JSONContent[],design=initialStyle,original=''):Draft{return {id:id(),title,doc:{type:'doc',attrs:{design},content},cover:defaultCover,original,updated:Date.now()}}
function sample(id:string){const t=templates.find(t=>t.id===id)!;const content=parseArticle(localizeExample(t.content));const heading=content.findIndex(n=>n.type==='heading'&&n.attrs?.level===1);const title=heading>=0?content.splice(heading,1)[0].content?.map(n=>n.text).join(''):null;return draft(id==='campus-event'?exampleTitle:title||t.name,content,styleFor(id))}
const tabs=[['素材',Layers],['模板',LayoutTemplate],['AI 助手',Sparkles],['封面',Photo],['导入',FileInput],['草稿',FolderOpen]] as const
function Toolbar({e,image}:{e:Editor;image:()=>void}){
 const chain=()=>e.chain().focus();const mark=e.getAttributes('textStyle')
 return <div className="toolbar"><IconBtn name="撤销" disabled={!e.can().undo()} onClick={()=>chain().undo().run()}><Undo2/></IconBtn><IconBtn name="重做" disabled={!e.can().redo()} onClick={()=>chain().redo().run()}><Redo2/></IconBtn><i/>
 <select aria-label="段落类型" value={e.getAttributes('heading').level||0} onChange={ev=>{const l=+ev.target.value;l?chain().setHeading({level:l as 1|2|3}).run():chain().setParagraph().run()}}><option value={0}>正文</option><option value={1}>大标题</option><option value={2}>小标题</option><option value={3}>三级标题</option></select>
 <select aria-label="选区字体" value={mark.fontFamily||''} onChange={ev=>ev.target.value?chain().setFontFamily(ev.target.value).run():chain().unsetFontFamily().run()}><option value="">字体</option><option value="Microsoft YaHei">微软雅黑</option><option value="SimSun">宋体</option><option value="KaiTi">楷体</option></select>
 <select aria-label="选区字号" value={mark.fontSize||''} onChange={ev=>ev.target.value?chain().setFontSize(ev.target.value).run():chain().unsetFontSize().run()}><option value="">字号</option>{[12,13,14,15,16,17,18,20,22,24,28,32].map(n=><option key={n} value={n+'px'}>{n}</option>)}</select><i/>
 <IconBtn name="加粗" active={e.isActive('bold')} onClick={()=>chain().toggleBold().run()}><Bold/></IconBtn><IconBtn name="斜体" active={e.isActive('italic')} onClick={()=>chain().toggleItalic().run()}><Italic/></IconBtn><IconBtn name="下划线" active={e.isActive('underline')} onClick={()=>chain().toggleUnderline().run()}><Underline/></IconBtn>
 <label className="ink" style={{borderColor:mark.color||'#167963'}}>A<input type="color" aria-label="文字颜色" value={mark.color||'#167963'} onChange={ev=>chain().setColor(ev.target.value).run()}/></label><i/>
 {['left','center','right'].map((a,i)=>{const Icon=[AlignLeft,AlignCenter,AlignRight][i];return <IconBtn key={a} name={['左对齐','居中','右对齐'][i]} active={e.isActive({textAlign:a})} onClick={()=>chain().setTextAlign(a).run()}><Icon/></IconBtn>})}<i/>
 <IconBtn name="列表" onClick={()=>chain().toggleBulletList().run()}><List/></IconBtn><IconBtn name="引用" onClick={()=>chain().toggleBlockquote().run()}><Quote/></IconBtn><IconBtn name="插入图片" onClick={image}><Photo/></IconBtn><IconBtn name="清除格式" onClick={()=>chain().unsetAllMarks().clearNodes().run()}><RemoveFormatting/></IconBtn></div>
}
function Work({initial,switchTo,identity,logout,suspended,onHome,onHistory}:{initial:Draft;switchTo:(d:Draft)=>void;identity:Identity;logout:()=>Promise<void>;suspended:boolean;onHome:()=>void;onHistory:(path:string)=>void}){
 const [title,setTitle]=useState(initial.title),[cover,setCover]=useState(initial.cover),[status,setStatus]=useState(initial.version?'已保存':'未保存'),[tab,setTab]=useState(window.innerWidth<=830?-1:0),[aside,setAside]=useState(false)
 const [modal,show]=useState(''),[result,setResult]=useState<ReturnType<typeof exportBody>>(),[drafts,setDrafts]=useState<DraftSummary[]>([]),[copying,setCopying]=useState(false)
 const [more,setMore]=useState(false),[navigation,setNavigation]=useState(false),[conflict,setConflict]=useState(false)
 const [autoUpload,setAutoUpload]=useState(!!initial.autoUpload),[confirmed,confirmUploads]=useState(!!initial.autoUpload)
 const [source,setSource]=useState(''),[mdMode,markdown]=useState(false),[prompt,setPrompt]=useState(initial.writing||''),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [photos,setPhotos]=useState<LocalPhoto[]>(initial.photos||[]),[vision,allowVision]=useState(false),[reading,setReading]=useState(false)
 const [documents,setDocuments]=useState<WritingDocument[]>(initial.documents||[])
 const locked=busy||reading
 const hasInput=prompt.trim()||documents.some(d=>d.text.trim())||photos.some(p=>vision||p.description.trim()||p.details?.trim())
 const [scene,setScene]=useState(scenes[0]),[custom,setCustom]=useState('')
 const [showPlan,setShowPlan]=useState(true)
 const [editing,setEditing]=useState<string|null>(null)
 const [proposal,propose]=useState<{draft?:Draft;used?:string[];reviews?:Review[];components?:string[];apply:(upload:boolean)=>void;summary:string}|null>(null)
 const recognition=usePhotoRecognition(setPhotos,()=>{propose(null);setError('')})
 const writingLocked=locked||!!recognition.progress
 const [preview,setPreview]=useState(false),[newDraftUpload,setNewDraftUpload]=useState(false)
 const template=custom||instruction(scene)
 function chooseScene(name:string){
  setScene(scenes.find(x=>x.name===name)!)
  try{setCustom(localStorage.getItem(`writing:${identity.user.id}:${name}`)||'')}catch{setCustom('')}
  propose(null);setError('')
 }
 useEffect(()=>chooseScene(scenes[0].name),[])
 function saveTemplate(value:string){
  const next=value===instruction(scene)?'':value
  try{
   if(next)localStorage.setItem(`writing:${identity.user.id}:${scene.name}`,next)
   else localStorage.removeItem(`writing:${identity.user.id}:${scene.name}`)
  }catch{notify('浏览器未能保存提示词，本次仍可使用')}
  setCustom(next);setEditing(null);propose(null)
 }

 const file=useRef<HTMLInputElement>(null),replace=useRef(false),paper=useRef<HTMLDivElement>(null),[hover,setHover]=useState<{index:number;top:number}|null>(null)
 const [version,update]=useState(0),[width,setWidth]=useState(375)
 const firstText=initial.doc.content?.findIndex(n=>n.type==='paragraph'||n.type==='heading')??-1
 const e=useEditor({extensions,content:initial.doc,shouldRerenderOnTransaction:true,editorProps:{attributes:{class:'wx-root',spellcheck:'false','aria-label':'编辑正文'},transformPastedHTML:s=>sanitize(s),handlePaste:(_,evt)=>{const img=evt.clipboardData?.files[0];if(img?.type.startsWith('image/')){readImage(img,false);return true}return false}},onCreate:({editor})=>{let first=-1;editor.state.doc.forEach((node,pos)=>{if(first===-1&&node.isTextblock)first=pos+1});if(firstText!==-1&&first>0)editor.commands.setTextSelection(first)},onUpdate:({transaction})=>{if(transaction.getMeta('addToHistory')!==false)update(v=>v+1)}})!
 const style=e.state.doc.attrs.design as ArticleStyle
 const {urls,progress,retry}=useImageUploads(e,!suspended&&autoUpload&&confirmed,version)
 const uploadToggle=<label><input type="checkbox" checked={autoUpload} onChange={ev=>setAutoUpload(ev.target.checked)}/> 确认 AI 稿件后自动上传正文图片</label>
 const snapshot=():Draft=>({...initial,autoUpload:autoUpload&&confirmed,title,cover,photos,documents,writing:prompt,doc:e.getJSON(),updated:Date.now()})
 const saved=useRef(initial.version?{id:initial.id,version:initial.version}:null),cache=useRef(new Map<string,string>())
 const edit=useRef(0),savedEdit=useRef(initial.version?0:-1),latest=useRef(snapshot),inFlight=useRef<Promise<boolean>|null>(null)
 const moving=useRef(false),conflicted=useRef(false)
 latest.current=snapshot
 function save(force=false):Promise<boolean>{
  if(inFlight.current)return inFlight.current.then(ok=>ok&&savedEdit.current!==edit.current?save(force):ok)
  if(conflicted.current)return Promise.resolve(false)
  if(savedEdit.current===edit.current||(!force&&edit.current===0&&!saved.current))return Promise.resolve(true)
  if(!imageSettings())return Promise.resolve(false)
  const revision=edit.current,value=latest.current()
  setStatus('保存中')
  const request=(async()=>{
   try{
    const result=await persistDraft(value,saved.current,cache.current)
    if(!saved.current&&!e.isDestroyed&&location.pathname==='/editor/new')history.replaceState(null,'','/editor/'+result.id)
    saved.current=result;savedEdit.current=revision
    setStatus(edit.current===revision?'已保存':'未保存')
    return true
   }catch(err){
    const collision=err instanceof ApiError&&err.status===409&&!err.sessionChanged
    if(collision){conflicted.current=true;setConflict(true)}
    setStatus(collision?'版本冲突':'保存失败')
    return false
   }finally{inFlight.current=null}
  })()
  inFlight.current=request
  return request
 }
 useEffect(()=>{if(suspended){show('');setPreview(false);propose(null);allowVision(false);recognition.toggle(false,[])}},[suspended])
 const firstSaveEffect=useRef(true)
 useEffect(()=>{
  if(firstSaveEffect.current){firstSaveEffect.current=false;return}
  edit.current++;if(!conflicted.current)setStatus('未保存')
  const timer=setTimeout(()=>{if(!moving.current)void save()},700)
  return()=>clearTimeout(timer)
 },[title,version,cover,photos,documents,prompt,autoUpload,confirmed,identity.workspace])
 useEffect(()=>{
  const warn=(ev:BeforeUnloadEvent)=>{if(edit.current!==savedEdit.current&&edit.current>0){ev.preventDefault();ev.returnValue=true}}
  addEventListener('beforeunload',warn);return()=>removeEventListener('beforeunload',warn)
 },[])
 useEffect(()=>{
  if(suspended)return
  const path=()=>'/editor/'+(saved.current?.id||'new')
  history.replaceState(null,'',path());document.title='编辑文稿 · 青简'
  const back=()=>{
   const target=location.pathname
   history.replaceState(null,'',path())
   void navigate(async()=>onHistory(target))
  }
  addEventListener('popstate',back)
  return()=>removeEventListener('popstate',back)
 },[suspended])
 async function refresh(offset=0){
  try{const page=await listDrafts(offset);setDrafts(old=>offset?[...old,...page.items]:page.items);setMore(page.more)}catch(err){notify((err as Error).message)}
 }
 useEffect(()=>{if(tab===5)void refresh()},[tab,identity.workspace])
 async function navigate(action:()=>Promise<void>){
  if(moving.current)return
  moving.current=true;setNavigation(true);e.setEditable(false)
  try{
   if(!await save()&&!window.confirm('当前修改未保存。继续会放弃当前修改，取消可重试或先下载备份。'))return
   await action()
  }catch(err){notify((err as Error).message)}finally{moving.current=false;if(!e.isDestroyed){e.setEditable(true);setNavigation(false)}}
 }
 function open(d:Draft){return navigate(async()=>{
  const saved=await persistDraft(d,null,cache.current)
  switchTo(await openDraft(saved.id))
 })}
 function openSaved(id:string){return navigate(async()=>switchTo(await openDraft(id)))}
 async function saveCopy(){
  if(moving.current)return
  moving.current=true;setNavigation(true);e.setEditable(false)
  try{const value=latest.current();const next=await persistDraft(value,null,cache.current);switchTo(await openDraft(next.id))}
  catch(err){notify((err as Error).message)}finally{moving.current=false;if(!e.isDestroyed){e.setEditable(true);setNavigation(false)}}
 }
 async function backup(){downloadFile((title||'稿件')+'.json',JSON.stringify(latest.current()),'application/json')}
 async function readImage(f:File,swap:boolean){
  if(!/^image\/(jpeg|png|gif|webp)$/.test(f.type)||f.size>7500000){notify('请选择 7 MB 以内的 JPG、PNG、GIF 或 WebP');return}
  const current=selected(e)
  try{const src=await uploadAsset(f);if(e.isDestroyed||moving.current)return
   if(swap){if(e.state.doc.nodeAt(current.pos)===current.node)e.view.dispatch(e.state.tr.setNodeMarkup(current.pos,undefined,{...current.node.attrs,src}))}
   else insert(e,{type:'image',attrs:{src,alt:f.name}})
  }catch(err){notify((err as Error).message)}
 }
 function inspect(type:string){const r=exportBody(e,style,type==='复制'?undefined:urls);setResult(r);if(type==='复制'&&!r.issues.length)void copy(r);else show(type)}
 async function copy(r:ReturnType<typeof exportBody>){
  if(copying)return
  const signal=workspaceSignal()
  setCopying(true)
  try{
   const prepared=await prepareRichTextForCopy(r.html,src=>uploadImage(src,()=>!signal.aborted),src=>assetPath.test(src))
   if(signal.aborted)return
   if(prepared.unresolved.length){
    notify(`有 ${prepared.unresolved.length} 张图片查询或转存失败，请检查网络及图床权限后重试`)
    return
   }
   setResult({...r,html:prepared.html})
   await copyRichText(prepared.html,r.text);show('')
   notify(prepared.uploaded?`正文已复制，已处理 ${prepared.uploaded} 张图片`:'正文已复制，请粘贴至公众号编辑器')
  }catch{show('手动复制')}finally{setCopying(false)}
 }
 function position(target:EventTarget){const root=e.view.dom;let el=target as HTMLElement;while(el&&el.parentElement!==root)el=el.parentElement!;if(!el||!paper.current)return null;return {index:[...root.children].indexOf(el),top:el.getBoundingClientRect().top-paper.current.getBoundingClientRect().top}}
 function drop(ev:DragEvent){const entry=registry.get(ev.dataTransfer.getData('studio-material')),from=ev.dataTransfer.getData('studio-move'),img=ev.dataTransfer.files[0];if(!entry&&!from&&!img)return;ev.preventDefault();ev.stopPropagation();const index=position(ev.target)?.index??e.state.doc.childCount-1;if(entry)insertSpec(e,entry.spec,index);else if(from)move(e,+from,index);else if(img)readImage(img,false);setHover(null)}
 function changePhotos(next:LocalPhoto[]){
  if(next.length!==photos.length)allowVision(false)
  setPhotos(next);propose(null);setError('')
 }
 async function addMaterials(files:File[]){
  setReading(true);setError('')
  try{
   const batch=await readMaterials(files,photos,documents)
   if(e.isDestroyed)return
   setDocuments(batch.documents)
   changePhotos(batch.photos)
   if(recognition.automatic)void recognition.run(batch.photos.slice(photos.length))
  }catch(err){setError((err as Error).message)}finally{setReading(false)}
 }
 async function ai(layout:boolean){const signal=workspaceSignal();setBusy(true);setError('');propose(null);const doc=e.state.doc
 try{if(!layout){
  const request=await draftRequest(buildPrompt(custom||instruction(scene,true),prompt),photos,vision,documents.filter(d=>d.text.trim()))
  signal.throwIfAborted()
  const article=composeArticle(scene,await post('draft',{...request,scene:scene.name},signal),photos,request.documents,custom+'\n'+prompt)
  const d=draft(article.title,article.content,article.design)
  d.photos=photos.filter(p=>!article.used.includes(p.id))
  d.cover={...defaultCover,title:article.title,badge:scene.name==='自由创作'?'校园速递':scene.name,layout:scene.cover}
  propose({draft:d,used:article.used,reviews:article.reviews,components:article.components,summary:article.html,apply:upload=>open({...d,autoUpload:upload})})
  setNewDraftUpload(autoUpload);setPreview(true)
 }else{
 const blocks=layoutSource(doc);if(!blocks.length)throw Error('请先输入正文')
 const checked=verifyLayout(blocks,await post('layout',{blocks},signal))
 propose({summary:checked.blocks.map((b,i)=>(b.role==='heading'?'标题 · ':'正文 · ')+blocks[i].text).join('\n\n'),apply:()=>{
  try{notify(applyLayout(e,doc,checked)?'已应用排版，可撤销':'当前排版与建议一致');confirmUploads(true)}
  catch(err){setError((err as Error).message)}
 }})}
 }catch(err){setError((err as Error).message)}finally{setBusy(false)}}
 const active=selected(e),wordCount=e.getText().replace(/\s/g,'').length
 return <><style>{scoped(sheet(style))}</style><header className="studio-header"><div className="brand"><span><Feather size={22}/></span>青简</div><i/><button className="plain center-back" aria-label="返回文稿中心" title="返回文稿中心" onClick={()=>void navigate(async()=>onHome())}><ArrowLeft/>文稿中心</button><button className="fileTitle" onClick={()=>setTab(5)}>{title||'未命名文稿'}</button><button className="saved" aria-label={`手动保存：${status}`} onClick={()=>void save(true)}><CheckCheck size={15}/>{status}</button><div className="spacer"/><button className="plain" aria-label="新建" onClick={()=>void navigate(async()=>switchTo(draft('',[paragraph('')])))}><FilePlus/>新建</button><button className="plain header-check" aria-label="排版检查" onClick={()=>inspect('排版检查')}><ClipboardCheck/>排版检查</button><button className="outline header-preview" aria-label="预览" onClick={()=>inspect('手机预览')}><Smartphone/><span>预览</span></button><button className="primary header-copy" aria-label="复制到公众号" onClick={()=>inspect('复制')}><Copy/><span>复制到公众号</span></button><button className="toggle" aria-label="切换属性面板" onClick={()=>setAside(!aside)}><PanelRight/></button><span className="workspace-user" title={identity.user.name}>{identity.user.name}</span><button className="icon workspace-logout" title="退出登录" aria-label="退出登录" disabled={navigation} onClick={()=>void navigate(logout)}><LogOut size={18}/></button></header>
 <div inert={navigation} className={'work '+(aside?'showProps':'')+(tab<0?' miniNav':'')}><nav>{tabs.map(([name,Icon],i)=><button key={name} className={tab===i?'active':''} onClick={()=>{setTab(tab===i?-1:i);setAside(false)}}><Icon size={21}/>{name}</button>)}</nav>
 {tab>=0&&<aside className="library">{tab===0?<Library editor={e} s={style}/>:tab===1?<Templates editor={e} s={style} newSample={id=>open(sample(id))}/>:tab===3?<Covers value={cover} onChange={setCover} title={title} s={style}/>:tab===4?<div className="pane stack scroller"><h2>导入文稿</h2><label className="outline picker"><Upload/>选择 TXT / Markdown<input hidden type="file" accept=".txt,.md,.markdown" onChange={async ev=>{const f=ev.target.files?.[0];if(f){setSource(await f.text());markdown(!/\.txt$/i.test(f.name))}}}/></label><textarea className="field" placeholder="在这里粘贴原文" rows={12} value={source} onChange={ev=>setSource(ev.target.value)}/><label><input type="checkbox" checked={mdMode} onChange={ev=>markdown(ev.target.checked)}/> 识别 Markdown 格式</label><button className="primary" disabled={!source.trim()} onClick={()=>{const unknown=new Set<string>();const content=parseArticle(source,mdMode,unknown);open(draft('',content,style,source));if(unknown.size)notify('未识别或未闭合的素材已保留为原文：'+[...unknown].join('、'))}}>导入为新稿</button>{initial.original&&<><h3>原稿对照</h3><pre>{initial.original}</pre></>}</div>:tab===5?<div className="pane scroller stack"><h2>我的草稿</h2><p className="muted">{identity.user.name}的个人空间 · 已保存的内容可换设备继续编辑。</p><button className="outline" onClick={()=>void backup()}>下载当前稿件备份</button>{!drafts.length&&<p className="muted">还没有已保存草稿，开始写作或从模板新建。</p>}{drafts.map(d=><button className="draft" key={d.id} onClick={()=>openSaved(d.id)}>{d.title||'未命名文稿'}{d.id===saved.current?.id?' · 当前':''}<small>{new Date(d.updated).toLocaleString()}</small></button>)}{more&&<button className="outline" onClick={()=>void refresh(drafts.length)}>加载更多</button>}</div>:<div className="pane stack scroller"><AISettings busy={writingLocked} onChange={()=>{recognition.toggle(false,[]);allowVision(false);setError('');propose(null)}}/>
 <div>
  <div className="between"><label htmlFor="scene">推文类型</label><button className="link" disabled={locked} onClick={()=>{setEditing(template);setShowPlan(!custom)}}>{custom?'编辑提示词':'查看提示词'}</button></div>
  <select className="field" id="scene" value={scene.name} disabled={locked} onChange={ev=>chooseScene(ev.target.value)}>{scenes.map(x=><option key={x.name}>{x.name}</option>)}</select>
  <div className="scene-materials" aria-live="polite">
   <strong>{scene.name} · 建议材料（选填）</strong>
   <div>文字：{scene.suggestedText}</div>
   <div>图片：{scene.suggestedImages}</div>
   <small>不必备齐，只写主题也能生成。未提供的信息会直接略过。</small>
  </div>
 </div>
 <div>
  <div className="between"><label htmlFor="writing-input">写作材料</label><button className="link" disabled={locked} onClick={()=>{
   const {from,to}=e.state.selection
   const text=e.state.doc.textBetween(from,to,'\n')
   if(!text.trim()){notify('请先在正文中选中要引用的文字');return}
   setPrompt(prompt?prompt+'\n'+text:text);propose(null)
  }}>引用选中文字</button></div>
  <textarea id="writing-input" className="field" rows={6} placeholder="输入主题、活动要点或素材说明，可补充字数和语气要求…" value={prompt} disabled={locked} onChange={ev=>{setPrompt(ev.target.value);propose(null)}}/>
 </div>
 <div className="photo-recognition">{uploadToggle}<small>仅本篇。确认生成稿或应用排版后，正文中的本地图片（含后续新增和替换）将上传至公开图床。未使用素材不上传。</small></div>
 <WritingMaterials recognition={recognition} documents={documents} changeDocs={next=>{setDocuments(next);propose(null);setError('')}} photos={photos} vision={vision} busy={locked} reading={reading} add={addMaterials} change={changePhotos} allow={enabled=>{allowVision(enabled);propose(null)}} insert={p=>insert(e,{type:'image',attrs:{src:p.src,caption:p.description,alt:p.description}})}/>
 <button className="primary" disabled={writingLocked||!hasInput} onClick={()=>ai(false)}><Sparkles/>一键生成推文</button>
 {!hasInput&&<small>请先输入主题或添加文稿。只有图片时，可先识别图片、手填描述或允许写作时看图。</small>}
 {proposal?.draft&&<button className="outline" onClick={()=>setPreview(true)}>查看生成预览</button>}
 <small>生成时发送提示词和写作材料。模型格式错误时会自动重试一次，可能产生额外费用。</small>
 <button className="outline" disabled={writingLocked} onClick={()=>ai(true)}>识别当前稿的标题和段落</button>
 <small>识别排版时只向模型发送普通段落和标题，不发送图片。</small>
 {busy&&<p role="status">正在生成…</p>}{error&&<p role="alert">{error}</p>}
 {proposal&&!proposal.draft&&<><pre>{proposal.summary}</pre><button className="primary" onClick={()=>{proposal.apply(autoUpload);propose(null)}}>应用排版</button></>}
 {editing!==null&&<Modal title={'写作提示词 · '+scene.name} close={()=>setEditing(null)}>
  <div className="seg" aria-label="提示词视图">
   <button aria-pressed={showPlan} className={showPlan?'on':''} onClick={()=>setShowPlan(true)}>成稿结构</button>
   <button aria-pressed={!showPlan} className={showPlan?'':'on'} onClick={()=>setShowPlan(false)}>编辑提示词</button>
  </div>
  {showPlan?<div className="writing-plan scroller">
   <div className="plan-intro"><strong>标题与导语</strong><p>{scene.opening}</p></div>
   <p>按下列顺序排版。每节 1–3 个短段，最多 1 张内容卡，配图跟随对应章节。缺项自动跳过。</p>
   {scene.structure.map((part,i)=><div className="plan-row" key={part.name}>
    <span>{String(i+1).padStart(2,'0')}</span><div><strong>{part.name}</strong><p>{part.task}</p><div className="plan-card">{part.kind} · {part.detail}</div></div>
   </div>)}
   <div className="plan-intro"><strong>收尾</strong><p>{scene.closing}</p></div>
   <p><strong>配图安排</strong>　{scene.visuals}</p>
  </div>:<div className="stack scroller">
   <label>写作要求<textarea className="field" rows={17} value={editing} onChange={ev=>setEditing(ev.target.value)}/></label>
   <small>{'{{sel}}'} 代表写作材料。可调整文风与内容要求，栏目顺序和组件规则由所选类型决定。</small>
   <div className="between"><button className="link" onClick={()=>setEditing(instruction(scene))}>恢复默认</button><button className="primary" disabled={!editing.trim()} onClick={()=>saveTemplate(editing)}>保存提示词</button></div>
  </div>}
 </Modal>}</div>}</aside>}
 <main><Toolbar e={e} image={()=>{replace.current=false;file.current?.click()}}/><input type="file" hidden ref={file} accept="image/*" onChange={ev=>{const f=ev.target.files?.[0];if(f)readImage(f,replace.current);ev.target.value=''}}/>
 <div className="workspace scroller"><div className="page"><div className="paper" ref={paper} onMouseMove={ev=>{const p=position(ev.target);if(p&&p.index!==hover?.index)setHover(p)}} onMouseLeave={()=>setHover(null)} onDropCapture={drop} onDragOverCapture={ev=>{if(ev.dataTransfer.types.some(x=>x.startsWith('studio')||x==='Files'))ev.preventDefault()}}>
 <div className="titleRow"><input aria-label="文章标题" placeholder="请输入文章标题" value={title} onChange={ev=>setTitle(ev.target.value)}/><IconBtn name="复制标题" onClick={async()=>{try{await copyRichText('',title);notify('标题已复制')}catch{notify('请选中标题后手动复制')}}}><Copy/></IconBtn></div>
 <div className="byline"><span>人工智能创作坊</span><span>校园活动</span></div>
 <EditorContent editor={e}/>{hover&&hover.index>=0&&hover.index<e.state.doc.childCount&&<button className="handle" draggable title="拖动排序" style={{top:hover.top}} onDragStart={ev=>ev.dataTransfer.setData('studio-move',String(hover.index))} onClick={()=>focusBlock(e,hover.index)}><GripVertical size={18}/></button>}
 </div></div></div>{autoUpload&&confirmed&&<div className="upload-strip">
  <span role="status">{progress.total?`正文图片已就绪 ${progress.done}/${progress.total}`:'正文图片自动上传已开启'}{progress.failed?` · ${progress.failed} 张失败，原图已保留`:''}</span>
  {!!progress.failed&&<button className="link" title={progress.error} onClick={retry}>重试失败图片</button>}
  <button className="link" onClick={()=>setAutoUpload(false)}>关闭自动上传</button>
 </div>}{conflict&&<div className="upload-strip" role="alert">草稿在其他设备已更新。<button className="link" onClick={()=>void saveCopy()}>另存为新稿</button><button className="link" onClick={()=>void backup()}>下载备份</button></div>}
 {status==='保存失败'&&<div className="upload-strip" role="alert">当前修改未保存。<button className="link" onClick={()=>void save(true)}>重试</button><button className="link" onClick={()=>void backup()}>下载备份</button></div>}
 <footer><button className="link mobile-save" onClick={()=>void save(true)}>{status}</button><span>共 {wordCount} 字</span><span>第 {active.index+1} / {e.state.doc.childCount} 块</span><div className="spacer"/><IconBtn name="上移当前块" disabled={!active.index} onClick={()=>move(e,active.index,active.index-1)}><ArrowUp/></IconBtn><IconBtn name="下移当前块" disabled={active.index===e.state.doc.childCount-1} onClick={()=>move(e,active.index,active.index+1)}><ArrowDown/></IconBtn><IconBtn name="添加段落" onClick={()=>insert(e,paragraph(''))}><Plus/></IconBtn><IconBtn name="删除块" onClick={()=>e.commands.deleteRange({from:active.pos,to:active.end})}><Trash2/></IconBtn></footer></main>
 <Inspector editor={e} s={style} resources={{title,photos,documents,vision,locked:writingLocked}} replaceImage={()=>{replace.current=true;file.current?.click()}}/></div>
 {preview&&proposal?.draft&&tab===2&&<Modal title="推文预览" close={()=>setPreview(false)}>
  <p className="muted">{scene.name} · 已匹配正文版式和封面。请核对文章内容。</p>
  {!!photos.length&&<p className="muted">选用 {proposal.used?.length} / {photos.length} 张：{proposal.used?.join('、')||'未选图'}{proposal.draft.photos?.length?'。未选用的 '+proposal.draft.photos.map(p=>p.id).join('、')+' 会保留在新稿「我的素材」中。':''}</p>}
  <MaterialReview reviews={proposal.reviews||[]} photos={photos} documents={documents} vision={vision} components={proposal.components||[]}/>
  <div className="phone scroller" style={{width:375}}><h2>{proposal.draft.title}</h2><div dangerouslySetInnerHTML={{__html:proposal.summary}}/></div>
  <div className="photo-recognition"><label><input type="checkbox" checked={newDraftUpload} onChange={ev=>setNewDraftUpload(ev.target.checked)}/> 新稿自动上传正文图片</label><small>仅将新稿正文图片及后续新增、替换的图片上传到公开图床。</small></div>
  <div className="between" style={{margin:'16px 0 0'}}><button className="outline" onClick={()=>setPreview(false)}>返回调整</button><button className="primary" onClick={()=>proposal.apply(newDraftUpload)}>新建为独立草稿</button></div>
 </Modal>}
 {modal&&result&&<Modal title={modal==='复制'?'复制前请确认':modal} close={()=>show('')}>{modal==='手机预览'||modal==='手动复制'?<>{modal==='手机预览'?<div className="seg">{[320,375,430].map(w=><button key={w} className={w===width?'on':''} onClick={()=>setWidth(w)}>{w} px</button>)}</div>:<p>请选择下方正文并按 Ctrl+C</p>}<div className="phone scroller" style={{width}}>{modal==='手机预览'&&<h2>{title}</h2>}<div dangerouslySetInnerHTML={{__html:result.html}}/></div></>:<div className="stack scroller"><p>{result.issues.length?`发现 ${result.issues.length} 处排版或资源提示`:'当前未发现排版问题'}</p>{result.issues.some(issue=>/图片/.test(issue.message))&&<p className="muted">本地或内网图片不能直接被公众号读取。点击下方按钮后，系统会先将图片转存到已配置的图床，再把图文一起复制；若转存失败，请配置图床或填写公开图片地址。</p>}{result.issues.map((issue,i)=><button key={i} className="issue" onClick={()=>{show('');requestAnimationFrame(()=>focusBlock(e,issue.index))}}>第 {issue.index+1} 块 · {issue.message}</button>)}<button className="primary" disabled={copying} onClick={()=>copy(result)}>{copying?'图片转存中…':result.issues.length?'处理图片并复制':'复制正文'}</button></div>}</Modal>}
 </>
}
function PersonalSpace({identity,logout,suspended}:{identity:Identity;logout:()=>Promise<void>;suspended:boolean}){
 const [current,setCurrent]=useState<Draft>(),[error,setError]=useState('')
 const [path,setPath]=useState(location.pathname)
 function visit(target:string,replace=false){
  const next=/^\/editor\/(new|[a-f0-9-]{36})$/i.test(target)?target:'/workspace'
  history[replace?'replaceState':'pushState'](null,'',next)
  setError('');setCurrent(undefined);setPath(next)
 }
 function switchTo(d:Draft){
  const next='/editor/'+(d.version?d.id:'new')
  if(location.pathname!==next)history.pushState(null,'',next)
  setPath(next);setCurrent(d)
 }
 useEffect(()=>{
  if(suspended||current)return
  const back=()=>visit(location.pathname,true)
  addEventListener('popstate',back)
  let active=true
  if(!path.startsWith('/editor/')){
   history.replaceState(null,'','/workspace');document.title='文稿中心 · 青简'
  }else if(path==='/editor/new')setCurrent(draft('',[paragraph('')]))
  else openDraft(path.slice(8)).then(d=>{if(active)setCurrent(d)}).catch(err=>{if(active)setError(err.message)})
  return()=>{active=false;removeEventListener('popstate',back)}
 },[path,suspended,current])
 if(current)return <Work key={current.id+'-'+(current.version??0)} initial={current} switchTo={switchTo} identity={identity} logout={logout} suspended={suspended} onHome={()=>visit('/workspace')} onHistory={target=>visit(target,true)}/>
 if(error)return <div className="workspace-loading"><p role="alert">{error}</p><button className="outline" onClick={()=>visit('/workspace',true)}>返回文稿中心</button></div>
 if(path.startsWith('/editor/'))return <div className="workspace-loading" role="status">正在打开文稿…</div>
 return <DraftCenter key={identity.workspace} identity={identity} logout={logout} visit={visit}/>
}
createRoot(document.getElementById('root')!).render(<><WorkspaceGate>{(identity,logout,suspended)=><PersonalSpace key={identity.user.id} identity={identity} logout={logout} suspended={suspended}/>}</WorkspaceGate><Toast/></>)
