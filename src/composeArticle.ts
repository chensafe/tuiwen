import {Editor,type JSONContent} from '@tiptap/core'
import {verifyDraft,omitMissing,type LocalPhoto,type WritingDocument,type featureKinds} from './contracts'
import {imageTextRaw,registry} from './materials'
import {extensions,exportBody,materialNode,paragraph} from './document'
import {styleFor} from './themes'
import type {Scene} from './prompts'

const features:Record<typeof featureKinds[number],[string,Record<string,string>]>={
 '背景':['card-border',{}],'现场手记':['b-tape-note',{label:'现场手记'}],
 '作品卡':['b-gradient-frame',{label:'作品一览'}],'成果卡':['card-gradient',{title:'作品亮点'}],
 '问题卡':['card-dashed',{}],'重点卡':['card-topbar',{title:'要点'}],
 '重点批注':['b-sidebar-label',{label:'重点'}],'回忆卡':['b-folded-card',{label:'校园记忆'}],'寄语':['b-centered-quote',{}],
}

const numberedTitles=['numbered','chapter','badge','part']
const plainTitles=['leftbar','lines','highlight','brackets','pill','shadow']

// 只匹配用户对标题款式的要求，不从文稿、图片或模型输出推断。
function requestsDistinctTitles(request:string){
 const text=request.replace(/[ \t]/g,'')
 const noRepeat=/标题(?:的)?(?:样式|款式|风格|版式|素材|组件|模板)?(?:都|也|各)?(?:不(?:能|要|得|允许)?重复|禁止重复|不复用|只用一次)/
 const different=/标题(?:的)?(?:样式|款式|风格|版式)(?:各|都|要)?(?:不同|不一样)|标题(?:使用|采用|用|换成)不同的?(?:样式|款式|风格|版式)/
 const noReuse=/(?:不要|不能|不得|禁止|不允许)(?:重复使用|重复用|复用|重复)(?:同一款|同款|相同的)?(?:章节|段落)?小?标题(?!文字|文案|内容)/
 return noRepeat.test(text)||different.test(text)||noReuse.test(text)
}

export function composeArticle(scene:Scene,result:unknown,photos:LocalPhoto[]=[],documents:WritingDocument[]=[],request=''){
 const {title,blocks,reviews,color,decoration,finish}=verifyDraft(result,photos,documents)
 const design=styleFor(scene.template)
 if(color)design.primary=color
 const divider=decoration?{圆点:'dots',菱形:'diamond',渐变:'gradient',星星:'stars',双线:'double',色块:'bars'}[decoration]:scene.divider
 const used:string[]=[]
 const content:JSONContent[]=[]
 const usedKeys=new Set<string>()
 const usedPhotos=new Map<string,string>()
 const numbered=numberedTitles.includes(scene.heading)
 const distinct=requestsDistinctTitles(request)
 const titles=[scene.heading,...(numbered?numberedTitles:plainTitles).filter(t=>t!==scene.heading)]
 function card(key:string,raw:string,params:Record<string,string>={}){
  const repeatable=!distinct&&key==='jinshu/title-'+scene.heading
  if(!repeatable&&usedKeys.has(key)){
   // 重复的内容卡改排为普通段落，保留标签和各行数据。
   for(const line of [params.label||params.title||params.标题,params.sub,...raw.split('\n')]){
    if(line)content.push(paragraph(line))
   }
   return
  }
  usedKeys.add(key)
  content.push(materialNode({key,raw,params,plain:true}))
 }
 let chapter=0,sectionTitle=''
 for(let i=0;i<blocks.length;i++){
  const block=blocks[i]
  if(block.type==='image'){
   const group=[block]
   if(block.frame==='组图')while(group.length<3){
    const next=blocks[i+1]
    if(next?.type!=='image'||next.frame!=='组图')break
    group.push(next);i++
   }
   const images=group.flatMap(item=>{
    const photo=photos.find(p=>p.id===item.photoId)!
    const review=reviews.find(r=>r.id===photo.id)!
    const first=usedPhotos.get(photo.src)
    if(first){
     review.position='未采用'
     review.role=`与 ${first} 为同一张图片，已保留首次配图`
     return []
    }
    usedPhotos.set(photo.src,photo.id)
    used.push(photo.id)
    review.position+=' · 第 '+used.length+' 张配图'
    return {src:photo.src,alt:item.text||omitMissing(photo.description)}
   })
   if(!images.length)continue
   const key=images.length===3?'it-trio-collage':images.length===2?'img-double':block.frame==='侧栏'&&images[0].alt?'img-side':block.frame==='拍立得'?'img-polaroid':'img-card'
   if(!block.frame||block.frame==='原图'||usedKeys.has('jinshu/'+key)){
    for(const {src,alt} of images)content.push({type:'image',attrs:{src,alt,caption:alt}})
   }else{
    const caption=images.map(img=>img.alt).filter(Boolean).join(' · ')
    card('jinshu/'+key,imageTextRaw(images,caption),images.length===3?{label:sectionTitle||'图集'}:{})
   }
   continue
  }
  switch(block.type){
   case 'feature':{
    const [key,defaults]=features[block.kind],params={...defaults}
    if(block.label&&defaults.label)params.label=block.label
    if(block.label&&defaults.title)params.title=block.label
    if(block.sub&&block.kind==='重点批注')params.sub=block.sub
    card('jinshu/'+key,block.text,params);continue
   }
   case 'timeline':card('jinshu/timeline',block.items.join('\n'));continue
   case 'checklist':card('jinshu/b-checklist',block.items.join('\n'),{title:block.label||'事项清单'});continue
   case 'info':case 'table':card(block.type==='info'?'doocs/InfoGrid':'doocs/TableBlock',block.rows.map(row=>row.join('|')).join('\n'));continue
   case 'steps':card('jinshu/b-step-cards',block.items.join('\n'),{title:block.label||'步骤'});continue
   case 'stats':card('jinshu/b-stat-ledger',block.rows.map(row=>row.join('：')).join('\n'),{title:block.label||'关键数据'});continue
   case 'qa':card('jinshu/qa-interview',block.question+'\n\n'+block.answer);continue
   case 'quote':card('jinshu/quote-big',block.text);continue
   case 'letter':card('jinshu/card-paper',block.text);continue
   case 'tip':card('doocs/TipBlock',block.text,{标题:block.label||'温馨提示'});continue
  }
  const {type,text}=block
  if(type==='heading'){
   if(text===title)continue
   if(content.length&&!chapter){
    content.push(materialNode({key:'jinshu/divider-'+divider,raw:'',params:{}}))
   }
   sectionTitle=text
   const heading=distinct?titles[chapter]:scene.heading
   const no=String(++chapter).padStart(2,'0')
   const withSub=['numbered','leftbar','chapter'].includes(heading)
   if(heading){
    const params:Record<string,string>={}
    if(numbered)params.no=no
    if(block.sub&&withSub)params.sub=block.sub
    card('jinshu/title-'+heading,text,params)
   }else content.push({type:'heading',attrs:{level:2},content:[{type:'text',text:(numbered?no+' ':'')+text}]})
   if(block.sub&&!withSub)content.push(paragraph(block.sub,true))
  }else content.push(paragraph(text))
 }
 const ending=scene.cover==='literary'?'end-circle':'end-lines'
 content.push(materialNode({key:'jinshu/'+ending,raw:'',params:finish?{text:finish}:{}}))
 const editor=new Editor({element:document.createElement('div'),editable:false,extensions,content:{type:'doc',attrs:{design},content}})
 try{return {title,content,design,used,reviews,components:[...usedKeys].map(key=>registry.get(key)!.name),html:exportBody(editor).html}}
 finally{editor.destroy()}
}
