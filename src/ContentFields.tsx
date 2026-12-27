import {uploadAsset} from './draftStorage'
import {useRef} from 'react'
import {ArrowUp,Plus,Trash2,Upload} from 'lucide-react'
import {type Material,registry} from './materials'
import {pictureSlots} from './materialAi'
import {IconBtn,notify} from './Panels'

export function ContentFields({spec,change}:{spec:Material;change:(raw:string)=>void}){
 const current=useRef(spec);current.current=spec
 const entry=registry.get(spec.key)
 if(spec.key==='doocs/TableBlock'||spec.key==='doocs/InfoGrid'){
 const rows=spec.raw.split('\n').map(row=>row.split('|'))
 function save(){change(rows.map(row=>row.join('|')).join('\n'))}
 return <div className="stack"><strong>表格内容</strong>{rows.map((row,i)=><div key={i} className="dataRow">{row.map((v,j)=><input key={j} className="field" aria-label={`第${i+1}行第${j+1}列`} value={v} onChange={ev=>{row[j]=ev.target.value.replaceAll('|','｜');save()}}/>)}<IconBtn name="删除行" disabled={rows.length===1} onClick={()=>{rows.splice(i,1);save()}}><Trash2/></IconBtn></div>)}<div className="actions"><button className="link" onClick={()=>{rows.push(rows[0].map(()=>''));save()}}><Plus/>增加行</button>{spec.key==='doocs/TableBlock'&&<><button className="link" onClick={()=>{rows.forEach(r=>r.push(''));save()}}>加列</button><button disabled={rows[0].length===1} onClick={()=>{rows.forEach(r=>r.pop());save()}}>删列</button></>}</div></div>
 }
 if(pictureSlots(spec.key)){
 const pattern=/!\[([^\]]*)\]\(([^)\s]+)\)/g
 const images=Array.from(spec.raw.matchAll(pattern),m=>({alt:m[1],src:m[2]}))
 const text=spec.raw.replace(pattern,'').replace(/^\n+/,'')
 function save(body=text){change(images.map(img=>`![${img.alt}](${img.src})`).join('\n')+'\n'+body)}
 return <>{images.map((img,i)=><div key={i} className="pictureField"><div className="actions"><img src={img.src} alt={img.alt}/><label className="picker"><Upload/>替换<input hidden type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={ev=>{const f=ev.target.files?.[0];if(!f)return;if(f.size>7500000){notify('图片请控制在 7 MB 以内');return}void uploadAsset(f).then(src=>{if(current.current!==spec)return;img.src=src;save()}).catch(err=>notify(err.message))}}/></label>{i>0&&<IconBtn name="图片上移" onClick={()=>{images.splice(i,1);images.splice(i-1,0,img);save()}}><ArrowUp/></IconBtn>}</div><input className="field" placeholder="图片说明" value={img.alt} onChange={ev=>{img.alt=ev.target.value.replaceAll(']','］');save()}}/><input className="field" placeholder="粘贴公开图片地址后回车" defaultValue={img.src.startsWith('https:')?img.src:''} key={img.src.slice(-32)} onKeyDown={ev=>{const v=ev.currentTarget.value;if(ev.key==='Enter'&&/^https:\/\/[^\s)]+$/.test(v)){img.src=v;save()}}}/></div>)}<label>图文内容<textarea className="field" rows={4} value={text} onChange={ev=>save(ev.target.value)}/></label></>
 }
 if(spec.key.startsWith('jinshu/qa-')||['qx-avatar-interview','qx-knowledge-card','qx-expanded-answer','qx-true-false','svg-tap-reveal'].includes(spec.key.split('/')[1])){
 const [q,...rest]=spec.raw.split('\n'),a=rest.join('\n').replace(/^\n/,'')
 return <><label>问题<input className="field" value={q} onChange={ev=>change(ev.target.value+'\n\n'+a)}/></label><label>回答<textarea className="field" rows={4} value={a} onChange={ev=>change(q+'\n\n'+ev.target.value)}/></label></>
 }
 return spec.raw||entry?.spec.raw?<label>素材内容<textarea className="field" rows={5} value={spec.raw} onChange={ev=>change(ev.target.value)}/></label>:null
}
