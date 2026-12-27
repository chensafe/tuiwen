import {spawn} from 'node:child_process'

const children=[['tsx','watch','server/index.ts'],['vite']].map(([tool,...args])=>spawn(process.execPath,[tool==='tsx'?'node_modules/tsx/dist/cli.mjs':'node_modules/vite/bin/vite.js',...args],{stdio:'inherit'}))
function stop(code=0){process.exitCode=code;for(const child of children)child.kill()}
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>stop())
for(const child of children){child.once('exit',(code)=>stop(code??0));child.once('error',()=>stop(1))}
