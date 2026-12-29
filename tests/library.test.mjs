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
  assert.ok((await second.preview(second.items[0].key)).error);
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
