export type Identity={user:{id:number;name:string};workspace:string}
export class ApiError extends Error{
 constructor(readonly status:number,message:string,readonly sessionChanged=false){super(message)}
}
let identity:Identity|undefined
let controller=new AbortController()
let imageConfig:{imageProvider:string;imageTarget:string}|undefined
export function setWorkspace(next?:Identity,config?:typeof imageConfig){
 controller.abort();controller=new AbortController();identity=next;imageConfig=config
}
export function imageSettings(){return imageConfig&&identity?{...imageConfig,owner:identity.user.id,workspace:identity.workspace}:undefined}
export const sessionEvent='qingjian:session-changed'
export function workspaceSignal(){return controller.signal}
export async function apiRequest<T>(route:string,options:RequestInit={}){
 const headers=new Headers(options.headers)
 const authRoute=route.startsWith('auth/')&&route!=='auth/logout'
 const captured=identity,scope=controller.signal
 headers.set('x-studio-client','1')
 if(captured)headers.set('x-studio-workspace',captured.workspace)
 const signal=authRoute?options.signal:options.signal?AbortSignal.any([scope,options.signal]):scope
 if(!authRoute&&!captured)throw new ApiError(401,'请先登录。')
 const res=await fetch('/api/'+route,{...options,headers,signal,cache:'no-store'})
 const data=await res.json().catch(()=>null)
 if(!res.ok){
  const changed=res.status===401||res.headers.get('x-studio-session-changed')==='1'
  if(!authRoute&&captured===identity&&changed)window.dispatchEvent(new Event(sessionEvent))
  throw new ApiError(res.status,data?.error||'无法连接工作台，请稍后重试。',changed)
 }
 if(!authRoute&&scope.aborted)throw new DOMException('工作台已关闭','AbortError')
 return data as T
}
export function post(route:string,body:unknown,signal?:AbortSignal){return send(route,body,'POST',signal)}
export function send<T=any>(route:string,body:unknown,method='POST',signal?:AbortSignal){return apiRequest<T>(route,{signal,method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})}
