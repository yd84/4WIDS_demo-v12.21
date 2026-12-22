import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const base = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(base,'dist');
for(const compact of [false,true]){
const bundle = await build({define:{PI4_BUILD:String(compact)},
  plugins:compact?[{name:'omit-unused-pbr-maps',setup(b){
    b.onLoad({filter:/_(arm|nor_gl|rough)_1k\.jpg$/},()=>({contents:'export default null',loader:'js'}));
  }}]:[],absWorkingDir:base,loader:{'.png':'dataurl','.jpg':'dataurl','.bin':'binary'},entryPoints:['main.js'],bundle:true,minify:true,
  write:false,format:'iife',target:'es2020',legalComments:'none'});
const get = p => readFile(path.join(base,p),'utf8');
const [template, baseStyle, compactPanel, brandStyle, license] = await Promise.all([get('page.html'),get('style.css'),get('panel-compact.css'),get('screensaver-brand.css'),get('node_modules/three/LICENSE')]);
const style=[baseStyle,compactPanel,brandStyle].join('\n');
const script = bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const html = template.replace('/* STYLES */',()=>style).replace('/* BUNDLE */',()=>'/*!\nThree.js 0.180.0\n'+license+'\n*/\n'+script);
await mkdir(dist,{recursive:true});
const output=compact?'pi4.html':'index.html';
await writeFile(path.join(dist,output),html);
if(!compact)await writeFile(path.join(dist,'turn-preview.html'),html.replace('<body>','<body data-turn-preview>'));
if(compact)await writeFile(path.join(dist,'pi4-check.html'),html);
console.log(output+' · '+Math.round(Buffer.byteLength(html)/1024)+' KiB');
}
