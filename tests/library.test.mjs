import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {Library,category}=require('../app/library');
const {runDownload}=require('../app/downloads');

function workspace(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'downloader-library-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const library=new Library(root,root,root);
  const dir=path.join(root,'custom');
  fs.mkdirSync(dir);
  library.setFolder(dir);
  return {library,root,dir};
}
test('settings survive a restart, share only appearance, and swap conflicting shortcuts',t=>{
  const {library,root,dir}=workspace(t);
  library.change('sort',true);
  library.change('key',{action:'history',key:'Ctrl+R'});
  library.change('appearance',{theme:'light',accent:'amber',folder:'ignore'});
  const restored=new Library(root,root,root);
  assert.equal(restored.folder,dir);
  assert.equal(restored.sort,true);
  assert.equal(restored.keys.history,'Ctrl+R');
  assert.equal(restored.keys.retry,'Ctrl+H');
  assert.deepEqual(JSON.parse(fs.readFileSync(restored.shared)),{theme:'light',accent:'amber'});
  assert.deepEqual(['ogg','png','rbxm','mp4','bin'].map(category),['Audio','Images','Models','Video','Other']);
  assert.throws(()=>library.setFolder(path.join(root,'missing')));
});
test('failed and skipped IDs retry without successful IDs or secrets',async t=>{
  const {library,root,dir}=workspace(t);
  library.change('sort',true);
  const ids=['123456','234567','345678'];
  const request={tab:'bulk',asset:ids.join(' '),place:'',cookie:'local-test'};
  const seen=[];
  let limited=true;
  t.mock.method(globalThis,'fetch',async url=>{
    const id=url.searchParams.get('id');
    seen.push(id);
    if(limited && id===ids[1]) return new Response('',{status:429});
    return new Response(Buffer.from('<roblox!fixture'));
  });
  const run=(lib,req)=>runDownload(req,{},lib.folder,new AbortController().signal,()=>{},lib);
  const outcome=await run(library,request);
  assert.ok(outcome.stopped);
  assert.equal(outcome.saved,1);
  assert.deepEqual(library.retry.ids,ids.slice(1));
  assert.equal(fs.readFileSync(library.file,'utf8').includes('local-test'),false);
  const second=new Library(root,root,root);
  assert.equal(second.items[0].file,path.join(dir,'Models','123456.rbxm'));
  limited=false;
  const next=await run(second,{...request,asset:second.retry.ids.join('\n')});
  assert.equal(next.saved,2);
  assert.deepEqual(seen,['123456','234567','234567','345678']);
  assert.equal(second.retry,null);
  assert.equal(second.items.length,3);
  assert.deepEqual(await second.preview(second.items[0].key),{model:'rbxm'});
  second.change('clear-history');
  assert.equal(second.items.length,0);
  assert.ok(fs.existsSync(path.join(dir,'Models','123456.rbxm')));
});
test('history previews known images only and handles missing or modified files',async t=>{
  const {library,dir}=workspace(t);
  const bytes=fs.readFileSync('app/src/mark.png');
  const file=path.join(dir,'999999.png');
  fs.writeFileSync(file,bytes);
  library.record('999999',file,bytes.length);
  const key=library.items[0].key;
  assert.equal((await library.preview(key)).mime,'image/png');
  assert.ok((await library.preview('not-an-item')).error);
  fs.writeFileSync(file,'changed');
  assert.ok((await library.preview(key)).error);
  fs.unlinkSync(file);
  assert.ok((await library.preview(key)).error);
});

test('History recognizes older binary downloads without renaming or editing them',async t=>{
  const {library,dir}=workspace(t);
  const cases={
    ktx:Buffer.from('ab4b5458203131bb0d0a1a0a','hex'),
    ktx2:Buffer.from('ab4b5458203230bb0d0a1a0a','hex'),
    rbxm:Buffer.from('<roblox!'),
    rbxmx:Buffer.from('\ufeff<?xml version="1.0"?>\n<roblox version="4">'),
    glb:Buffer.from('676c544602000000','hex')
  };
  for (const [model,bytes] of Object.entries(cases)) {
    const file=path.join(dir,model+'.bin');
    fs.writeFileSync(file,bytes);
    library.record('100000',file,bytes.length);
    assert.deepEqual(await library.preview(library.items[0].key),{model});
    assert.deepEqual(fs.readFileSync(file),bytes);
  }
  const bad=path.join(dir,'bad.bin');
  fs.writeFileSync(bad,'not a file type');
  library.record('123456',bad,fs.statSync(bad).size);
  assert.ok((await library.preview(library.items[0].key)).error);
});

test('KTX downloads use their own extension and sort into Images',async t=>{
  const {library,dir}=workspace(t);
  library.change('sort',true);
  const bytes=Buffer.from('ab4b5458203230bb0d0a1a0a','hex');
  t.mock.method(globalThis,'fetch',async ()=>new Response(bytes));
  const result=await runDownload({tab:'bulk',asset:'123456',place:'',cookie:'test'}, {},
    dir,new AbortController().signal,()=>{},library);
  assert.equal(result.saved,1);
  assert.deepEqual(fs.readFileSync(path.join(dir,'Images','123456.ktx2')),bytes);
});

test('fit preserves negative coordinates and recovers from malformed or missing display state',()=>{
  const {fit}=require('../app/window-state');
  const primary={x:0,y:0,width:1536,height:840};
  const left={x:-1920,y:-100,width:1920,height:1080};
  const last={x:-1620,y:-35,width:900,height:620};
  assert.deepEqual(fit(last,[primary,left]),last);
  assert.deepEqual(fit(last,[primary]),{...last,x:0,y:0});
  assert.deepEqual(fit({...primary,x:500,width:4000,height:2000},[primary]),primary);
  assert.equal(fit({...last,x:'1'},[primary]),undefined);
  assert.equal(fit(null,[primary]),undefined);
});
