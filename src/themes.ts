import { themes as jinThemes } from './vendor/themes'
import { templates as jinTemplates } from './vendor/templates'
import { fillPlaceholders } from './vendor/core/color'
import { BASE_CSS,CODE_CSS } from './vendor/core/render/baseCss'
import { parseCss } from './vendor/core/render/inline'
import classic from './doocs/default.css?raw'
import grace from './doocs/grace.css?raw'
import simple from './doocs/simple.css?raw'
import base from './doocs/base.css?raw'
export const themes=[...jinThemes,...['经典','优雅','简洁'].map((name,i)=>({name,id:'doocs/'+['default','grace','simple'][i],css:base+[classic,grace,simple][i],defaults:{primary:['#146c58','#6152ae','#34495e'][i],fontSize:16},codeTheme:'light' as const}))]
export const exampleTitle='走进 AI 创作坊，探索创意新可能'
export const templates=[
 {id:'campus-event',name:'活动回顾',theme:'simple',primary:'#167963',description:'现场纪实 · 图文回顾',content:`![同学们在创作坊交流创意](/team.jpg)

## 当灵感遇见人工智能

12 月 18 日，人工智能创作坊迎来校园开放日。同学们带着各自的创意，在这里开启了一场关于技术与想象力的探索。

## 从想法到作品

同学们依次体验了三个互动项目，从写下第一条提示词，到生成属于自己的校园海报。

![创作坊小组讨论](/campus.jpg)

同学们依次分享了作品，也记录下了创作过程中遇到的问题和新的发现。

:::divider-diamond
:::

图文 / 人工智能创作坊`},
 {id:'campus-award',name:'竞赛喜报',theme:'chinese-ancient',primary:'#bc4238',description:'荣誉表彰 · 团队风采',content:'## 祝贺获奖团队\n\n在本次校园创意设计大赛中，创作坊团队荣获一等奖。\n\n![团队风采](/campus.jpg)\n\n## 作品简介\n\n同学们用手中的画笔与数字工具，记录下四季校园。'},
 {id:'campus-notice',name:'活动通知',theme:'tech-blue',primary:'#3365be',description:'报名信息 · 日程安排',content:'## 创作工坊招募中\n\n欢迎对生成式设计感兴趣的同学参加。\n\n:::card-border\n时间：周五 14:00\n\n地点：创新实验室\n:::\n\n## 参与方式\n\n请联系创作坊报名。'},...jinTemplates]
export const initialStyle={templateId:'campus-event',theme:'simple',primary:'#167963',fontSize:16,font:'system-ui',line:1.85,gap:16}
export type ArticleStyle=typeof initialStyle
export function styleFor(id:string,current=initialStyle){const t=templates.find(t=>t.id===id)!;return {...current,templateId:id,theme:t.theme,primary:t.primary||themes.find(a=>a.id===t.theme)!.defaults.primary}}
// Only style existing top-level roles. Components keep their own internal layout.
const layouts:Record<string,{heading:string;body:string;image:string;caption:string}>={
 'campus-event':{heading:'border-left:4px solid {primary};padding-left:12px;font-size:21px;text-align:left;font-weight:750',body:'letter-spacing:0.4px',image:'border-radius:5px',caption:'text-align:center'},
 'campus-award':{heading:'text-align:center;border-bottom:2px solid {primary};padding:8px 0',body:'letter-spacing:1px',image:'border:1px solid {primary};padding:4px',caption:'color:{primary};letter-spacing:1px'},
 'campus-notice':{heading:'text-align:left;background:{primary}12;padding:10px 14px;border-left:3px solid {primary}',body:'letter-spacing:0.2px',image:'border-radius:0',caption:'text-align:left;border-left:2px solid {primary};padding-left:8px'},
 'weekly-digest':{heading:'text-align:left;border-top:3px solid {primary};padding-top:10px',body:'letter-spacing:0.5px',image:'border-radius:10px',caption:'text-align:left;color:{primary}'},
 'tutorial':{heading:'text-align:left;border-left:5px solid {primary};padding-left:10px',body:'letter-spacing:0.3px',image:'border-radius:8px;border:1px solid #dce7de',caption:'text-align:left'},
 'tech-article':{heading:'text-align:left;border-bottom:2px solid {primary};padding-bottom:7px',body:'letter-spacing:0.1px',image:'border-radius:3px;border:1px solid #dce4ef',caption:'text-align:right'},
 'reading-notes':{heading:'text-align:center;letter-spacing:2px',body:'letter-spacing:0.8px;text-indent:2em',image:'border-radius:0;padding:6px;border:1px solid #ded8ca',caption:'font-style:italic'},
 'festival-greeting':{heading:'text-align:center;letter-spacing:3px;border-bottom:1px dashed {primary};padding-bottom:8px',body:'letter-spacing:1.2px',image:'border-radius:16px',caption:'letter-spacing:2px;color:{primary}'},
 'double-eleven':{heading:'text-align:center;background:{primary}14;border-radius:20px;padding:8px',body:'letter-spacing:0.6px',image:'border-radius:12px',caption:'font-weight:600;color:{primary}'},
 'company-news':{heading:'text-align:left;border-bottom:1px solid {primary};padding-bottom:10px',body:'letter-spacing:0.5px;text-indent:2em',image:'border-radius:0',caption:'text-align:center;letter-spacing:1px'},
}
function layoutCss(id:string,primary:string){
 const rules=layouts[id]
 if(!rules)return ''
 return `
 .wx-root > h1,.wx-root > h2,.wx-root > h3,.wx-root > h4,.wx-root > h5,.wx-root > h6 {color:{primary};${rules.heading}}
 .wx-root > h2 .wx-h2-content {border:none;padding:0;color:inherit;background:transparent}
 .wx-root > p.wx-p {${rules.body}}
 .wx-root > figure > img {box-sizing:border-box;${rules.image}}
 .wx-root > figure > figcaption,.wx-root > p.caption {text-indent:0;${rules.caption}}
 `.replaceAll('{primary}',primary)
}
export function sheet(s:ArticleStyle){
 const theme=themes.find(t=>t.id===s.theme) || themes[0]
 const colors:Record<string,string>={'md-font-family':s.font,'md-font-size':`${s.fontSize}px`,'md-line-height':String(s.line),'md-block-spacing':'1','md-link-color':s.primary,'md-primary-color':s.primary,'foreground':'210 16% 20%','muted-foreground':'210 10% 42%','md-blockquote-background':'#f4f6f8','blockquote-background':'#f4f6f8'}
 const css=theme.css.replace(/var\(--([\w-]+)\)/g,(_,key)=>colors[key]||'inherit')
 return fillPlaceholders(BASE_CSS+CODE_CSS[theme.codeTheme]+css+`
 .wx-root { font-family:${s.font}; font-size:${s.fontSize}px; line-height:${s.line}; ${s.theme==='geek-dark'?'':'color:#303c39;padding:0;'} overflow-wrap:anywhere }
 .wx-root > p {line-height:${s.line}; margin:${s.gap}px 0; font-size:${s.fontSize}px;white-space:pre-wrap}
 .wx-root img {max-width:100%;height:auto}
 .wx-root > figure {margin:14px 0}
 .wx-root figcaption {text-align:center;color:#71817f;font-size:13px;margin-top:7px}
 .wx-root > figure > img {display:block;width:100%;border-radius:5px;margin:14px auto 8px}
 .wx-root > p.caption {font-size:13px;text-align:center;color:#808b8b;margin:8px 0 18px}
 .wx-root > h2 {line-height:1.45}
 .wx-root > figure:first-child {margin-top:0}
 .wx-root > figure:first-child img {margin-top:0}
 .wx-root > p:first-child {margin-top:0}
 `+layoutCss(s.templateId,s.primary),s)
}
export function scoped(css:string){return parseCss(css).map(r=>`.paper ${r.selector}{${r.decls.map(([k,v])=>`${k}:${v}`).join(';')}}`).join('\n')}
