import {z} from 'zod'
import {legible} from './vendor/core/color.js'
export const maxPhotos=40
export const maxPreviewLength=650000
export const recognitionBatchSize=4
const photoId=z.string().regex(/^P[1-9]\d*$/)
const preview=z.string().max(maxPreviewLength).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/)
export const recognitionInput=z.strictObject({
 vision:z.literal(true),photos:z.array(z.strictObject({id:photoId,preview})).min(1).max(recognitionBatchSize)
}).refine(({photos})=>new Set(photos.map(p=>p.id)).size===photos.length)
const documentId=z.string().regex(/^D[1-9]\d*$/)
const documentSchema=z.strictObject({id:documentId,name:z.string().min(1).max(255),text:z.string().trim().min(1).max(45000)})
export type WritingDocument=z.infer<typeof documentSchema>
export const draftInput=z.object({
 scene:z.string().max(30).optional(),
 prompt:z.string().trim().min(1).max(45000),
 documents:z.array(documentSchema).default([]),
 vision:z.boolean().default(false),
 photos:z.array(z.strictObject({
  id:photoId,description:z.string().max(250),details:z.string().max(500).optional(),
  preview:preview.optional(),
 })).max(maxPhotos).default([]),
}).refine(({documents,prompt})=>new Set(documents.map(d=>d.id)).size===documents.length&&documents.reduce((n,d)=>n+d.text.length,prompt.length)<=45000)
 .refine(({photos,vision})=>new Set(photos.map(p=>p.id)).size===photos.length&&photos.every(p=>!!p.preview===vision))
export type DraftInput=z.infer<typeof draftInput>
export type LocalPhoto={id:string;description:string;details?:string;src:string}
const short=z.string().trim().min(1).max(250)
const review=z.strictObject({id:z.union([photoId,documentId]),summary:short,role:short,position:short})
export type Review=z.infer<typeof review>
const cell=short.regex(/^[^|\r\n]+$/)
const row=z.array(cell).min(2).max(4)
const line=short.regex(/^[^\r\n]+$/)
// 兼容旧提示词或模型返回的填空标记。只处理新生成的内容，不改原稿。
const missing=/(?<!等)待(?:填写|补充|核实|确认)|配图建议[：:]|此处插入(?:图片|照片)|(?:材料|资料)(?:不足|未提供)|(?:^|[：:【（\[])\s*(?:待定|未提供|暂无|不详|TBD|_{2,})(?:$|[。；】）\]])/i
export function omitMissing(text:string){
 return text.split(/(?<=[。！？；\n])/).filter(sentence=>!missing.test(sentence.trim())).join('').trim()
}
export const accent=z.string().trim().regex(/^#[a-f\d]{6}$/i).transform(value=>legible(value,'#ffffff',4.5))
export const decoration=z.enum(['圆点','菱形','渐变','星星','双线','色块'])
export const photoFrame=z.enum(['原图','图卡','侧栏','拍立得','组图'])
export const ornament=z.string().trim().min(1).max(32).regex(/^[^<>\r\n]+$/).refine(s=>!!omitMissing(s)&&!missing.test(s)&&!/(?:https?:|data:|!\[|^\.{2,}$)/i.test(s))
const visualText=z.string().trim().min(1).max(500).refine(s=>omitMissing(s)===s&&!/(?:https?:|data:|!\[|[<>])|^(?:未知|无法识别|不清楚|图片名称|画面描述)$/i.test(s))
export const photoNotes=z.object({description:ornament.pipe(visualText),details:visualText}).refine(n=>n.description!==n.details)
export type PhotoNotes=z.infer<typeof photoNotes>
const cardFields={label:ornament.optional(),sub:ornament.optional()}
export const featureKinds=['背景','现场手记','作品卡','成果卡','问题卡','重点卡','重点批注','回忆卡','寄语'] as const
export const draftSchema=z.strictObject({
 color:accent.optional(),decoration:decoration.optional(),finish:ornament.optional(),
 reviews:z.array(review).default([]),
 title:z.string().trim().max(150).transform(text=>omitMissing(text.replace(/[【\[][^】\]\n]*[】\]]/g,part=>missing.test(part)?'':part))).pipe(z.string().min(1)),
 blocks:z.array(z.union([
  z.strictObject({type:z.literal('placeholder'),text:z.string().optional()}),
  z.strictObject({type:z.enum(['heading','paragraph','tip']),...cardFields,text:z.string().trim().min(1).max(5000)}),
  z.strictObject({type:z.literal('image'),photoId,frame:photoFrame.optional(),text:z.string().trim().max(250)}),
  z.strictObject({type:z.literal('feature'),...cardFields,kind:z.enum(featureKinds),text:z.string().trim().min(1).max(600)}),
  z.strictObject({type:z.enum(['quote','letter']),text:z.string().trim().min(1).max(600)}),
  z.strictObject({type:z.literal('qa'),question:line,answer:z.string().trim().min(1).max(1000)}),
  z.strictObject({type:z.enum(['steps','checklist','timeline']),...cardFields,items:z.array(line).min(2).max(8)}),
  z.strictObject({type:z.literal('stats'),...cardFields,rows:z.array(z.tuple([line.regex(/\d/).regex(/^[^:：]+$/),line])).min(2).max(6)}),
  z.strictObject({type:z.literal('info'),rows:z.array(z.tuple([cell,cell])).min(2).max(10)}),
  z.strictObject({type:z.literal('table'),rows:z.array(row).min(2).max(20).refine(rows=>rows.every(r=>r.length===rows[0].length))}),
 ])).min(1).max(150).transform(blocks=>{
  const kept=blocks.filter(b=>b.type!=='placeholder').filter(b=>{
   if(b.type==='qa')return !missing.test(b.question)&&!missing.test(b.answer)
   if('items' in b){
    b.items=b.items.filter(item=>!missing.test(item))
    return b.items.length>=2
   }
   if('rows' in b){
    if(b.type==='table'&&b.rows[0].some(cell=>missing.test(cell)))return false
    for(let i=b.rows.length-1;i>=0;i--)if(b.rows[i].some(cell=>missing.test(cell)))b.rows.splice(i,1)
    return b.rows.length>=2
   }
   b.text=omitMissing(b.text)
   return b.type==='image'||!!b.text
  })
  return kept.filter((block,i)=>block.type!=='heading'||(kept[i+1]&&kept[i+1].type!=='heading'))
 })
}).refine(d=>d.blocks.some(b=>b.type==='paragraph'),'缺少正文段落')
export function verifyDraft(result:unknown,photos:{id:string}[],documents:{id:string}[]=[]){
 const draft=draftSchema.parse(result)
 const available=new Set(photos.map(p=>p.id))
 for(const block of draft.blocks){
  if(block.type==='image'&&!available.delete(block.photoId))throw Error('模型引用了未知或重复的图片，请重新生成。')
 }
 const pending=new Set([...documents,...photos].map(item=>item.id))
 for(const item of draft.reviews){
  if(!pending.delete(item.id))throw Error('素材定位含未知或重复编号，请重新生成。')
  if(item.id.startsWith('P')&&available.has(item.id)!==(item.position==='未采用'))throw Error(`${item.id} 的素材定位与正文配图不一致，请重新生成。`)
 }
 if(pending.size)throw Error(`模型遗漏素材定位：${[...pending].join('、')}，请重新生成。`)
 return draft
}
export const editActions=['润色','精简','扩写','按资料填充','仅调整样式'] as const
export const editInput=z.strictObject({action:z.enum(editActions),input:draftInput})
export const editResult=z.object({
 text:z.string().trim().max(12000).optional(),
 params:z.record(z.string().max(32),z.string().trim().max(250)).default({}),
 photoIds:z.array(photoId).max(3).default([]),
})
export const layoutInput=z.array(z.object({id:z.string().min(1),text:z.string()})).min(1)
export const layoutSchema=z.strictObject({blocks:z.array(z.strictObject({id:z.string().min(1),role:z.enum(['heading','paragraph'])})).min(1)})
export function verifyLayout(source:z.infer<typeof layoutInput>,result:unknown){
 const {blocks}=layoutSchema.parse(result)
 if(new Set(source.map(x=>x.id)).size!==source.length || blocks.length!==source.length||blocks.some((b,i)=>b.id!==source[i].id))throw Error('排版结果与原稿不一致')
 return {blocks}
}
