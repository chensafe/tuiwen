import {describe,expect,it,vi} from 'vitest'
import {prepareRichTextForCopy} from '../src/vendor/core/clipboard'

describe('prepareRichTextForCopy',()=>{
 const local='data:image/png;base64,AAAA'
 it('转存本地图片并复用同一地址',async()=>{
  const upload=vi.fn(async()=> 'https://cdn.example.com/photo.png')
  const result=await prepareRichTextForCopy(`<p><img src="${local}"></p><p><img src="${local}"></p><p><img src="https://cdn.example.com/ok.png"></p>`,upload)
  expect(upload).toHaveBeenCalledTimes(1)
  expect(result.uploaded).toBe(1)
  expect(result.unresolved).toEqual([])
  expect(result.html.match(/https:\/\/cdn\.example\.com\/photo\.png/g)).toHaveLength(2)
  expect(result.html).toContain('https://cdn.example.com/ok.png')
 })

 it('转存内联背景图',async()=>{
  const upload=vi.fn(async()=> 'https://cdn.example.com/bg.png')
  const result=await prepareRichTextForCopy(`<section style="background-image:url('${local}')"></section>`,upload)
  expect(upload).toHaveBeenCalledTimes(1)
  expect(result.html).toContain('url(\'https://cdn.example.com/bg.png\')')
 })

 it('转存失败时返回未处理图片而不伪装成功',async()=>{
  const upload=vi.fn(async()=>{throw Error('图床不可用')})
  const result=await prepareRichTextForCopy(`<img src="${local}">`,upload)
  expect(result.uploaded).toBe(0)
  expect(result.unresolved).toEqual([local])
  expect(result.html).toContain(local)
 })
})
