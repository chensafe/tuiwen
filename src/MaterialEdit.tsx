import {useEffect,useRef,useState} from 'react'
import {workspaceSignal} from './studioApi'
import {Sparkles} from 'lucide-react'
import type {Editor} from '@tiptap/core'
import type {LocalPhoto,WritingDocument} from './contracts'
import {registry,renderMaterial,type Material} from './materials'
import {describeMaterial,editModes,nearbyText,pictureSlots,reviseMaterial,applyMaterialEdit,type EditAction} from './materialAi'
import {selected} from './document'
import {Modal,notify,post} from './Panels'
import {draftRequest} from './WritingMaterials'

export type EditResources={title:string;photos:LocalPhoto[];documents:WritingDocument[];vision:boolean;locked:boolean}
type Props={editor:Editor;spec:Material;resources:EditResources}
export function MaterialEdit(props:Props){
 const [open,setOpen]=useState(false)
 if(!editModes(props.spec).length)return <small>此素材没有可供 AI 调整的文字或样式。</small>
 return <><button className="outline" disabled={props.resources.locked} onClick={()=>setOpen(true)}><Sparkles/>AI 改写组件</button>
 {open&&<EditDialog {...props} close={()=>setOpen(false)}/>}</>
}
function EditDialog({editor,spec,resources,close}:Props&{close:()=>void}){
 const {title,photos,documents,vision}=resources
 const modes=editModes(spec),slots=pictureSlots(spec.key)
 const active=useRef(true)
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[])
 const [target]=useState(()=>({doc:editor.state.doc,pos:selected(editor).pos,spec}))
 const style=target.doc.attrs.design
 const [action,choose]=useState<EditAction>(modes[0])
 const [request,write]=useState(''),[context,includeContext]=useState(false),[docs,includeDocs]=useState(false),[pictures,includePhotos]=useState(false)
 const [busy,wait]=useState(false),[error,report]=useState('')
 const [preview,show]=useState<{next:Material;html:string;ids:string[]}>()
 const canPick=action!=='仅调整样式'&&slots>0
 function render(m:Material){return renderMaterial(m,style.primary,style.fontSize)}
 async function generate(){
  const signal=workspaceSignal()
  wait(true);report('')
  try{
   if(editor.state.doc!==target.doc||spec!==target.spec)throw Error('组件已经变化，请关闭后重新打开。')
   const include=canPick&&pictures
   const selectedPhotos=include?photos:[]
   const prompt=JSON.stringify({要求:request.trim(),组件:describeMaterial(spec,action,style.primary),上下文:context?nearbyText(editor,title):undefined})
   const input=await draftRequest(prompt,selectedPhotos,include&&vision,docs?documents.filter(d=>d.text.trim()):[])
   if(!active.current||signal.aborted)return
   const result=await post('material-edit',{action,input},signal)
   if(!active.current)return
   const next=reviseMaterial(spec,action,result,selectedPhotos)
   const html=render(next)
   if(html.includes('data-failed'))throw Error('改写结果无法渲染，请调整要求。')
   show({next,html,ids:include?result.photoIds:[]})
  }catch(err){report((err as Error).message)}finally{wait(false)}
 }
 function apply(){
  try{applyMaterialEdit(editor,target.doc,target.pos,preview!.next);close();notify('已改写当前组件，可撤销')}
  catch(err){report((err as Error).message)}
 }
 return <Modal title={'AI 改写 · '+registry.get(spec.key)?.name} close={close}>
  {preview?<div className="scroller edit-preview">
   <details><summary>查看原组件</summary><div dangerouslySetInnerHTML={{__html:render(target.spec)}}/></details>
   <h3>改写预览</h3>
   <div dangerouslySetInnerHTML={{__html:preview.html}}/>
   {!!preview.ids.length&&<p>替换图位：{preview.ids.join('、')} · 使用本地原图</p>}
   <small>仅替换当前组件，其他内容不变。</small>
  </div>:<div className="stack scroller edit-form">
   <label>改写方式<select className="field" value={action} disabled={busy} onChange={ev=>choose(ev.target.value as EditAction)}>{modes.map(m=><option key={m}>{m}</option>)}</select></label>
   {action==='按资料填充'&&<small>将替换示例文案。请填写事实要点或勾选下方资料；不替换图片时保留原图。</small>}
   <label>具体要求（选填）<textarea className="field" rows={3} maxLength={2000} disabled={busy} value={request} onChange={ev=>write(ev.target.value)} placeholder={action==='仅调整样式'?'如：使用沉稳的深蓝色，适合学院新闻':'如：结合活动内容，改写为面向新生的口吻'}/></label>
   <fieldset disabled={busy}><legend>参考资料（选填）</legend>
    <label><input type="checkbox" checked={context} onChange={ev=>includeContext(ev.target.checked)}/> 参考文章标题和前后各两块文字</label>
    {!!documents.length&&<label><input type="checkbox" checked={docs} onChange={ev=>includeDocs(ev.target.checked)}/> 发送已上传的 {documents.length} 份文稿全文</label>}
    {canPick&&(photos.length?<label><input type="checkbox" checked={pictures} onChange={ev=>includePhotos(ev.target.checked)}/> 从 {photos.length} 张照片中选图替换（最多 {slots} 张）</label>:<small>可先在「AI 助手 → 我的素材」添加照片，再让 AI 选图。</small>)}
    {canPick&&pictures&&<small>{vision?'已允许 AI 看图，将发送以上照片的压缩预览、名称和画面描述。':'只发送照片编号、名称和画面描述。可在「AI 助手」授权看图。'}</small>}
   </fieldset>
   <small>默认只发送本次要求、当前组件文字、图注、可改参数和主色。不发送组件原图。确认应用前不会改动原稿。</small>
  </div>}
  {error&&<p role="alert">{error}</p>}
  <div className="between edit-actions"><button className="outline" onClick={()=>{if(!preview)close();else{show(undefined);report('')}}}>{preview?'返回调整':'取消'}</button>
   {preview?<button className="primary" onClick={apply}>确认应用</button>:<button className="primary" disabled={busy||action==='按资料填充'&&!request.trim()&&!context&&!docs&&!(canPick&&pictures)} onClick={generate}>{busy?'正在改写…':'生成预览'}</button>}
  </div>
 </Modal>
}
