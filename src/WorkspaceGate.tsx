import {useEffect,useRef,useState,type ReactNode} from 'react'
import {Feather} from 'lucide-react'
import {apiRequest,ApiError,send,sessionEvent,setWorkspace,type Identity} from './studioApi'

const sessionSignal='qingjian:signin-change'
function announce(){try{localStorage.setItem(sessionSignal,`${Date.now()}-${Math.random()}`)}catch{}}
type Props={children:(identity:Identity,logout:()=>Promise<void>,suspended:boolean)=>ReactNode}
export function WorkspaceGate({children}:Props){
 const [signed,setSigned]=useState<Identity>(),[locked,setLocked]=useState(true),[loading,setLoading]=useState(true),[error,setError]=useState('')
 const current=useRef<Identity>(undefined),sequence=useRef(0),signing=useRef(false)
 useEffect(()=>{
  if(loading||!locked)return
  const loginPath=()=>{history.replaceState(null,'','/login');document.title='登录 · 青简'}
  loginPath();addEventListener('popstate',loginPath)
  return()=>removeEventListener('popstate',loginPath)
 },[loading,locked])
 async function activate(value:Identity,seq:number){
  if(seq!==sequence.current)return
  setWorkspace(value)
  try{
   const config=await apiRequest<{imageProvider:string;imageTarget:string}>('studio-config')
   if(seq!==sequence.current)return
   setWorkspace(value,config);current.current=value;setSigned(value);setLocked(false)
  }catch(err){if(seq===sequence.current)setWorkspace();throw err}
 }
 async function check(shield=false){
  if(signing.current)return
  const seq=++sequence.current
  if(shield){setWorkspace();setLocked(true);setError('')}
  try{
   const value=await apiRequest<Identity>('auth/session')
   if(seq!==sequence.current)return
   if(!shield&&current.current?.workspace===value.workspace)return
   if(current.current&&current.current.workspace!==value.workspace){
    setWorkspace();setLocked(true);setError('登录状态已在其他标签页变更。请重新登录以继续。');return
   }
   await activate(value,seq)
  }catch(err){
   if(seq!==sequence.current)return
   if(err instanceof ApiError&&err.status===401){setWorkspace();setLocked(true);return}
   if(shield||!current.current)setError(err instanceof Error?err.message:'暂时无法连接工作台。')
  }finally{if(seq===sequence.current)setLoading(false)}
 }
 useEffect(()=>{
  void check(true)
  const storage=(ev:StorageEvent)=>{if(ev.key===sessionSignal)void check(true)}
  const refresh=()=>{if(!document.hidden)void check()}
  const expired=()=>{setWorkspace();setLocked(true);setLoading(false);setError('会话已变更或过期，请重新登录。');++sequence.current}
  addEventListener('storage',storage);addEventListener('focus',refresh);addEventListener(sessionEvent,expired);document.addEventListener('visibilitychange',refresh)
  const timer=setInterval(refresh,30000)
  return()=>{removeEventListener('storage',storage);removeEventListener('focus',refresh);removeEventListener(sessionEvent,expired);document.removeEventListener('visibilitychange',refresh);clearInterval(timer)}
 },[])
 async function login(studentId:string,password:string){
  const seq=++sequence.current
  setError('')
  signing.current=true
  try{const value=await send<Identity>('auth/login',{studentId,password});announce();await activate(value,seq)}finally{signing.current=false}
 }
 async function logout(){
  await send('auth/logout',{})
  ++sequence.current;setWorkspace();current.current=undefined;setSigned(undefined);setLocked(true);setError('');announce()
 }
 return <>
  {signed&&<div hidden={locked} inert={locked}>{children(signed,logout,locked)}</div>}
  {locked&&<div className="login-page">
   <section className="login-intro"><div className="login-mark"><Feather size={24}/>青简</div><p className="login-kicker">校园公众号创作工作台</p><h1>写作、排版与发布，<br/>都在你的工作台。</h1><p>统一认证登录后，草稿和私有图片只对你的账号可见。</p></section>
   <section className="login-card"><span className="login-kicker">校园统一认证</span><h2>{signed?'重新登录':'登录青简'}</h2>
    {loading?<p role="status">正在检查登录状态…</p>:<LoginForm login={login} notice={error}/>}
   </section>
  </div>}
 </>
}
function LoginForm({login,notice}:{login:(id:string,password:string)=>Promise<void>;notice:string}){
 const [student,setStudent]=useState(''),[password,setPassword]=useState(''),[pending,setPending]=useState(false),[error,setError]=useState('')
 return <form className="stack" onSubmit={async ev=>{
  ev.preventDefault();if(pending)return;setPending(true);setError('')
  try{await login(student,password)}catch(err){setError(err instanceof Error?err.message:'登录失败，请稍后重试。')}finally{setPassword('');setPending(false)}
 }}>
  <label>学号<input className="field" required name="username" autoComplete="username" inputMode="numeric" pattern="[0-9]{4,32}" value={student} onChange={e=>setStudent(e.target.value)} placeholder="请输入学号"/></label>
  <label>密码<input className="field" required name="password" type="password" autoComplete="current-password" maxLength={256} value={password} onChange={e=>setPassword(e.target.value)} placeholder="请输入统一认证密码"/></label>
  {(error||notice)&&<p role="alert">{error||notice}</p>}
  <button className="primary" disabled={pending}>{pending?'登录中…':'登录个人工作台'}</button>
  <small>仅在可信校园内网使用。工作台使用 HTTP，连接未加密。</small>
 </form>
}
