import {useEffect,useState} from 'react'
import {Settings2,PlugZap} from 'lucide-react'
import {Modal,notify,post} from './Panels'

type Status={url:string;model:string;hasKey:boolean;local:boolean;ready:boolean}
export function AISettings({busy,onChange}:{busy:boolean;onChange:()=>void}){
 const [status,setStatus]=useState<Status>()
 const [open,setOpen]=useState(false)
 const [error,setError]=useState('')
 function read(){
  setError('')
  post('ai-settings',{action:'read'}).then(setStatus).catch(err=>setError(err.message))
 }
 useEffect(read,[])
 return <div>
  <div className="between"><h2>AI 助手</h2><button className="link" disabled={busy||(!status&&!error)} onClick={()=>status?setOpen(true):read()}><Settings2 size={16}/>{error?'重新读取':'模型设置'}</button></div>
  {error?<small role="alert">{error}</small>:status&&<button className="ai-status" disabled={busy} onClick={()=>setOpen(true)}>
   <span className={status.ready?'connected':''}/>{status.ready?status.model:'未配置模型，点击设置'}
  </button>}
  {open&&status&&<SettingsForm status={status} close={()=>setOpen(false)} saved={value=>{setStatus(value);setOpen(false);onChange()}}/>}
 </div>
}

function SettingsForm({status,close,saved}:{status:Status;close:()=>void;saved:(value:Status)=>void}){
 const [url,setUrl]=useState(status.url),[model,setModel]=useState(status.model),[key,setKey]=useState('')
 const [pending,setPending]=useState(''),[error,setError]=useState(''),[tested,setTested]=useState(false)
 const reuse=status.hasKey&&url.trim()===status.url
 async function request(action:'save'|'test'|'reset'){
  if(action==='reset'&&!window.confirm('清除你保存的模型地址、名称和密钥？'))return
  setPending(action);setError('');setTested(false)
  try{
   const result=await post('ai-settings',action==='reset'?{action}:{action,url,model,key})
   if(action==='test'){setTested(true);return}
   saved(result);notify(action==='save'?'模型设置已生效':'个人配置已清除')
  }catch(err){setError((err as Error).message)}finally{setPending('')}
 }
 return <Modal title="模型设置" close={()=>{if(!pending)close()}}>
  <form className="stack scroller ai-form" onChange={()=>{setTested(false);setError('')}} onSubmit={ev=>{ev.preventDefault();if(!pending)void request('save')}}>
   <small>使用兼容 OpenAI Chat Completions 且支持 JSON 输出的服务。</small>
   <label>API 地址<input className="field" required type="url" value={url} disabled={!!pending} onChange={ev=>setUrl(ev.target.value)} placeholder="https://api.example.com/v1" spellCheck={false}/>
    <small>支持 HTTP 和 HTTPS，填写基础地址（如 http://10.0.0.10:8000/v1）或完整的 /chat/completions 地址。内网模型需要工作台服务器能访问。</small>
    {/^http:/i.test(url.trim())&&<small role="alert">HTTP 会明文传输密钥、稿件和你允许 AI 查看的图片。请仅在可信网络中使用，优先选择 HTTPS。</small>}
   </label>
   <label>模型名称<input className="field" required value={model} disabled={!!pending} onChange={ev=>setModel(ev.target.value)} placeholder="填写服务商提供的模型 ID" spellCheck={false}/></label>
   <label>API 密钥<input className="field" type="password" autoComplete="new-password" required={!reuse} value={key} disabled={!!pending} onChange={ev=>setKey(ev.target.value)} placeholder={reuse?'已设置，留空沿用当前密钥':'输入此接口的 API Key'}/></label>
   <small>密钥在服务器加密保存，仅供当前账号使用，不写入草稿。测试只发送固定短句，可能产生少量费用。</small>
   {error&&<p role="alert">{error}</p>}
   {tested&&<p role="status">连接成功，模型已返回有效 JSON。保存后生效。</p>}
   <div className="actions">
    {status.local&&<button type="button" className="clear" disabled={!!pending} onClick={()=>request('reset')}>清除配置</button>}
    <div className="spacer"/>
    <button type="button" className="outline" disabled={!!pending} onClick={ev=>{if(ev.currentTarget.form?.reportValidity())void request('test')}}><PlugZap/>{pending==='test'?'测试中…':'测试连接'}</button>
    <button className="primary" disabled={!!pending}>{pending==='save'?'保存中…':'保存设置'}</button>
   </div>
  </form>
 </Modal>
}
