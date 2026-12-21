import {useEffect,useRef,useState,type Dispatch,type SetStateAction} from 'react'
import {post} from './Panels'
import {Images,Trash2} from 'lucide-react'
import {maxPhotos,maxPreviewLength,recognitionBatchSize,type PhotoNotes,type LocalPhoto,type DraftInput,type WritingDocument,type Review} from './contracts'

async function loadImage(src:string){
 const img=new Image()
 img.src=src
 await img.decode()
 return img
}
export async function readMaterials(files:File[],existing:LocalPhoto[],previous:WritingDocument[]=[]){
 const isDocument=(f:File)=>/\.(txt|md|markdown)$/i.test(f.name)
 if(existing.length+files.filter(f=>!isDocument(f)).length>maxPhotos)throw Error(`每篇最多添加 ${maxPhotos} 张图片，当前还可添加 ${maxPhotos-existing.length} 张。`)
 const photos=[...existing],documents=[...previous]
 let nextDoc=Math.max(0,...documents.map(d=>Number(d.id.slice(1))))+1
 let next=Math.max(0,...photos.map(p=>Number(p.id.slice(1))))+1
 for(const f of files){
  if(isDocument(f)){
   if(f.size>150000)throw Error('文字文件过大，请节选后添加。')
   const text=(await f.text()).trim()
   if(!text)throw Error(`${f.name} 没有可读取的文字。`)
   documents.push({id:'D'+nextDoc++,name:f.name,text});continue
  }
  if(!/^image\/(jpeg|png|webp|gif)$/.test(f.type)||f.size>7*1024*1024)throw Error('请选择单张不超过 7 MB 的 JPG、PNG、WebP、GIF，或 TXT、Markdown 文稿。')
  const src=await new Promise<string>((resolve,reject)=>{
   const reader=new FileReader()
   reader.onload=()=>resolve(String(reader.result))
   reader.onerror=()=>reject(Error('图片读取失败，请重新选择。'))
   reader.readAsDataURL(f)
  })
  try{await loadImage(src)}catch{throw Error(`无法打开 ${f.name}，请检查图片文件。`)}
  photos.push({id:'P'+next++,description:'',src})
 }
 return {photos,documents}
}

async function thumbnail(src:string){
 const img=await loadImage(src)
 const scale=Math.min(1,768/Math.max(img.naturalWidth,img.naturalHeight))
 const canvas=document.createElement('canvas')
 canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale))
 const ctx=canvas.getContext('2d')!
 ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height)
 const data=canvas.toDataURL('image/jpeg',0.75)
 return data.length<=maxPreviewLength?data:canvas.toDataURL('image/jpeg',0.45)
}
export async function draftRequest(prompt:string,photos:LocalPhoto[],vision:boolean,documents:WritingDocument[]=[]):Promise<DraftInput>{
 const list:DraftInput['photos']=[]
 for(const {id,description,details,src} of photos){
  list.push(vision?{id,description,details,preview:await thumbnail(src)}:{id,description,details})
 }
 return {prompt,photos:list,vision,documents}
}

function incomplete(p:LocalPhoto){return !p.description.trim()||!p.details?.trim()}
export function fillPhotoNotes(photos:LocalPhoto[],batch:LocalPhoto[],notes:Record<string,PhotoNotes>){
 return photos.map(p=>{
  const original=batch.find(o=>o.id===p.id&&o.src===p.src),note=notes[p.id]
  if(!original||!note)return p
  // 只填请求前后都为空的字段，保留已有说明和识别期间的手改。
  return {...p,description:!p.description.trim()&&p.description===original.description?note.description:p.description,
   details:!p.details?.trim()&&p.details===original.details?note.details:p.details}
 })
}
export function usePhotoRecognition(setPhotos:Dispatch<SetStateAction<LocalPhoto[]>>,invalidate:()=>void){
 const [automatic,setAutomatic]=useState(false),[error,setError]=useState('')
 const [progress,setProgress]=useState<{done:number;total:number}|null>(null)
 const controller=useRef<AbortController|null>(null)
 useEffect(()=>()=>controller.current?.abort(),[])
 function stop(){controller.current?.abort();controller.current=null;setProgress(null);setError('')}
 async function run(photos:LocalPhoto[]){
  const pending=photos.filter(incomplete)
  if(!pending.length||controller.current)return
  const task=new AbortController(),total=pending.length
  controller.current=task;invalidate();setError('');setProgress({done:0,total})
  try{
   const failed:string[]=[]
   for(let i=0;i<total;i+=recognitionBatchSize){
    const batch=pending.slice(i,i+recognitionBatchSize)
    const previews=await Promise.all(batch.map(async p=>({id:p.id,preview:await thumbnail(p.src)})))
    if(task.signal.aborted)return
    const notes:Record<string,PhotoNotes>=await post('recognize-photos',{vision:true,photos:previews},task.signal)
    if(task.signal.aborted)return
    for(const p of batch)if(!notes[p.id])failed.push(p.id)
    setPhotos(current=>fillPhotoNotes(current,batch,notes))
    setProgress({done:i+batch.length,total})
   }
   if(failed.length)setError(`${failed.join('、')} 未能识别，可重试或手动填写。`)
  }catch(err){if(!task.signal.aborted)setError((err as Error).message)}
  finally{if(controller.current===task){controller.current=null;setProgress(null)}}
 }
 function toggle(enabled:boolean,photos:LocalPhoto[]){
  setAutomatic(enabled)
  if(enabled)void run(photos);else stop()
 }
 return {automatic,toggle,run,progress,error,stop}
}

type Props={recognition:ReturnType<typeof usePhotoRecognition>;photos:LocalPhoto[];documents:WritingDocument[];changeDocs:(documents:WritingDocument[])=>void;vision:boolean;busy:boolean;reading:boolean;add:(files:File[])=>void;change:(photos:LocalPhoto[])=>void;allow:(enabled:boolean)=>void;insert:(photo:LocalPhoto)=>void}
export function WritingMaterials({recognition,photos,documents,changeDocs,vision,busy,reading,add,change,allow,insert}:Props){
 const input=useRef<HTMLInputElement>(null)
 const {progress,automatic}=recognition
 const missing=photos.filter(incomplete).length
 return <section className="writing-materials">
  <div className="between"><h3>我的素材 <small>图片 {photos.length}/{maxPhotos} · 文稿 {documents.length}</small></h3>
   <button className="link" disabled={busy||!!progress} onClick={()=>input.current?.click()}><Images size={16}/>{reading?'读取中…':'添加素材'}</button>
   <input ref={input} hidden disabled={busy||!!progress} type="file" multiple aria-label="上传写作素材" accept="image/jpeg,image/png,image/webp,image/gif,.txt,.md,.markdown" onChange={ev=>{const files=Array.from(ev.target.files||[]);ev.target.value='';if(files.length)add(files)}}/>
  </div>
  <small>可多选图片（每张 ≤ 7 MB）、TXT 和 Markdown。文稿按文件编号，生成时发送文件名和全文。</small>
  <div className="photo-recognition">
   <label><input type="checkbox" checked={automatic} disabled={busy||!!progress&&!automatic} onChange={ev=>recognition.toggle(ev.target.checked,photos)}/> 上传后自动识别图片</label>
   <small>自动补全已有和新增图片的名称、画面描述，只填空白项。识别会发送压缩预览给当前视觉模型，可能产生费用。</small>
   {progress?<div className="between"><span role="status">识别中 {progress.done}/{progress.total}</span><button className="link" onClick={recognition.stop}>停止本次</button></div>:!!photos.length&&<div className="between"><span role="status">已填全 {photos.length-missing}/{photos.length}</span>
    {!!missing&&<button className="link" disabled={busy} onClick={()=>recognition.run(photos)}>{recognition.error?'重试识别':'补识别'} {missing} 张</button>}</div>}
   {recognition.error&&!!missing&&<small role="alert">{recognition.error}</small>}
  </div>
  {photos.length>0&&<><label><input type="checkbox" checked={vision} disabled={busy} onChange={ev=>allow(ev.target.checked)}/> 允许 AI 看图（写作时）</label>
  <small>{vision?'写作时会发送所有照片的压缩预览。':'写作时只发编号、名称和画面描述。请核对识别结果。'}</small></>}
  {documents.map(doc=><div className="writing-doc" key={doc.id}>
   <details><summary>{doc.id} · {doc.name}（{doc.text.length} 字）</summary>
    <textarea className="field" aria-label={doc.id+' 文稿内容'} rows={5} disabled={busy} value={doc.text} onChange={ev=>changeDocs(documents.map(d=>d===doc?{...doc,text:ev.target.value}:d))}/>
   </details>
   <button aria-label={'移除 '+doc.id} disabled={busy} onClick={()=>changeDocs(documents.filter(d=>d!==doc))}><Trash2 size={15}/></button>
  </div>)}
  {photos.map(photo=><div className="writing-photo" key={photo.id}>
   <img src={photo.src} alt={photo.description||photo.id}/>
   <div><div className="between"><strong>{photo.id}</strong><button className="link" disabled={busy} onClick={()=>insert(photo)}>插入正文</button><button aria-label={'移除 '+photo.id} disabled={busy||!!progress} onClick={()=>change(photos.filter(p=>p!==photo))}><Trash2 size={15}/></button></div>
    <input className="field" aria-label={photo.id+' 图片名称'} placeholder="图片名称，如：作品展示" maxLength={250} value={photo.description} disabled={busy} onChange={ev=>change(photos.map(p=>p===photo?{...p,description:ev.target.value}:p))}/>
   </div>
   <textarea className="field" aria-label={photo.id+' 画面描述'} placeholder="画面描述：主体、场景和细节，供 AI 写作参考" rows={3} maxLength={500} value={photo.details??''} disabled={busy} onChange={ev=>change(photos.map(p=>p===photo?{...p,details:ev.target.value}:p))}/>
  </div>)}
 </section>
}

export function MaterialReview({reviews,photos,documents,vision,components}:{reviews:Review[];photos:LocalPhoto[];documents:WritingDocument[];vision:boolean;components:string[]}){
 if(!reviews.length&&!components.length)return null
 return <details className="material-review">
  <summary>素材定位与选用 · {reviews.length} 份素材，{components.length} 种组件</summary>
  <div className="scroller">
   {!!photos.length&&<small>{vision?'已发送压缩预览，请核对画面识别结果。':'未发送图片，定位仅依据文字说明。'}</small>}
   {reviews.map(item=>{
    const photo=photos.find(p=>p.id===item.id)
    const doc=documents.find(d=>d.id===item.id)
    return <div className="review-item" key={item.id}>
     {photo&&<img src={photo.src} alt={photo.id}/>}
     <div><strong>{item.id} {doc?.name} · {item.position}</strong><br/>{item.summary}<br/>定位：{item.role}</div>
    </div>
   })}
   {!!components.length&&<p>素材库：{components.join('、')}</p>}
  </div>
 </details>
}
