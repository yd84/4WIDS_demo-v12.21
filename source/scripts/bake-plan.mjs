import {build} from 'esbuild';
import {chromium} from 'playwright';
import {readFile,writeFile} from 'node:fs/promises';
const code=(await build({entryPoints:['scripts/plan-studio.js'],write:false,bundle:true,format:'iife',define:{PI4_BUILD:'false'},loader:{'.bin':'binary','.jpg':'dataurl'}})).outputFiles[0].text;
const b=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:process.platform==='darwin'?['--use-angle=metal','--ignore-gpu-blocklist']:['--enable-unsafe-swiftshader']});
try{
const p=await b.newPage({offline:true});p.on('pageerror',console.error);p.on('console',m=>{if(m.type()==='error') console.log(m.text())});
await p.addScriptTag({content:code});
const layers=await p.evaluate(()=>window.bakePlan());
for(const [key,url] of Object.entries(layers)){
  await writeFile('assets/plan/'+key+'.png',Buffer.from(url.split(',')[1],'base64'));
}
}finally{await b.close()}
