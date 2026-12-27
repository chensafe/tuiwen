import {isIP} from 'node:net'

const localHost=/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/

export function isLocalRequest(remoteAddress:string|undefined,host:string|undefined){
 return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(remoteAddress||'')&&localHost.test(host||'')
}

export function isPrivateLanAddress(address:string|undefined){
 const value=(address||'').replace(/^::ffff:/i,'')
 if(isIP(value)===4){
  const parts=value.split('.').map(Number)
  const [a,b]=parts
  return a===10||a===192&&b===168||a===172&&b>=16&&b<=31
 }
 if(isIP(value)===6){
  const first=value.split(':')[0].toLowerCase().padStart(4,'0')
  return /^f[cd]/.test(first)||/^fe[89ab]/.test(first)
 }
 return false
}

export function studioHost(env:Record<string,string|undefined>){
 return env.STUDIO_HOST||(env.STUDIO_LAN?.toLowerCase()==='true'?'0.0.0.0':'127.0.0.1')
}
