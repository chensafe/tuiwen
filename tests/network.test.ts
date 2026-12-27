// @vitest-environment node
import {expect,it} from 'vitest'
import {isLocalRequest,isPrivateLanAddress,studioHost} from '../server/network'

it('默认只监听本机，显式开启内网后监听所有接口',()=>{
 expect(studioHost({})).toBe('127.0.0.1')
 expect(studioHost({STUDIO_LAN:'true'})).toBe('0.0.0.0')
 expect(studioHost({STUDIO_LAN:'TRUE',STUDIO_HOST:'192.168.1.20'})).toBe('192.168.1.20')
})

it('只把私有网段识别为局域网地址',()=>{
 for(const address of ['10.0.0.8','172.16.0.8','172.31.255.254','192.168.1.20','::ffff:192.168.1.20','fd12:3456::8','fe80::8'])expect(isPrivateLanAddress(address)).toBe(true)
 for(const address of ['8.8.8.8','172.15.0.8','172.32.0.8','192.167.1.20','2001:db8::8','not-an-ip'])expect(isPrivateLanAddress(address)).toBe(false)
})

it('本机配置接口要求本机回环地址和 localhost 主机名',()=>{
 expect(isLocalRequest('127.0.0.1','localhost:5186')).toBe(true)
 expect(isLocalRequest('::ffff:127.0.0.1','127.0.0.1:5186')).toBe(true)
 expect(isLocalRequest('192.168.1.20','192.168.1.20:5186')).toBe(false)
 expect(isLocalRequest('127.0.0.1','192.168.1.20:5186')).toBe(false)
})
