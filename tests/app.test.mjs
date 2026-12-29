import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Updates, newer, release, verify, name } = require('../app/updates.js');
const { Forms } = require('../app/forms.js');
const { parse } = require('../app/src/ids.js');
const bytes = Buffer.from('MZ-test-only');
const tag = 'v50000.1.10';
const item = {
  name, size: bytes.length,
  digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex'),
  browser_download_url: 'https://github.com/MerrickBro/Roblox-Asset-Downloader/releases/download/'+tag+'/'+name
};
const data = { tag_name:tag, assets:[item] };

function profile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'asset-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('all app scripts parse', () => {
  for (const file of ['index','updates','forms','downloads','library','src/script','src/ids','src/preload','src/library-ui'])
    execFileSync(process.execPath, ['--check','app/'+file+'.js']);
});

test('bulk paste finds six or more digits in prose, preserves precision and deduplicates', () => {
  assert.deepEqual(parse('12345 /foo123456a text\nrbxassetid://123456 999999999999999999','asset',true),
    {ids:['123456','999999999999999999'],duplicates:1});
  assert.ok(parse('55 12345','asset',true).error);
});

test('restores both forms and only remembers opted-in secrets', {skip:process.platform !== 'win32'}, t => {
  const file = path.join(profile(t),'forms.bin');
  const storage = { isEncryptionAvailable:()=>true, encryptString: value=>Buffer.from(value),
    decryptString: value=>value.toString() };
  const forms = new Forms(file,storage);
  const input = forms.view();
  input.tab='bulk';
  input.bulk.asset='ID 123456';
  input.single.place='12345';
  input.bulk.cookie='test-only';
  input.single.cookie='discard';
  input.bulk.remember=true;
  assert.equal(forms.save(input),'');
  const restored = new Forms(file,storage).view();
  assert.equal(restored.tab,'bulk');
  assert.equal(restored.bulk.asset,input.bulk.asset);
  assert.equal(restored.single.place,input.single.place);
  assert.equal(restored.bulk.useStored,true);
  assert.equal(restored.single.useStored,false);
  assert.equal(restored.bulk.cookie,undefined);
  assert.ok(forms.clear().ok);
  assert.equal(fs.existsSync(file),false);
});

test('only accepts a newer stable release for this repository with a valid digest', () => {
  assert.ok(newer('1.0.10','1.0.9'));
  for (const v of ['1.0.9','0.9.9','1.0.10beta','1.0.10.0','1.0.65536','1.0.09'])
    assert.equal(newer(v,'1.0.9'),false);
  const asset = release(data,'1.0.0');
  assert.equal(release(data,tag.slice(1)),null);
  assert.equal(release({...data,prerelease:true},'1.0.0'),null);
  assert.equal(release({...data,draft:true},'1.0.0'),null);
  for (const change of [{name:'other.exe'},{browser_download_url:'https://example.org/other.exe'},
    {size:0},{size:2**30},{digest:null}])
    assert.throws(()=>release({...data,assets:[{...item,...change}]},'1.0.0'));
  verify(bytes,asset);
  assert.throws(()=>verify(Buffer.from('MZ-test-onlx'),asset));
  assert.throws(()=>verify(bytes.subarray(1),asset));
});

test('Auto stages a verified installer and refuses to launch modified bytes', async t => {
  const dir = profile(t);
  const updates = new Updates(dir,()=>{});
  const calls = [];
  t.mock.method(globalThis, 'fetch',async url=>{
    calls.push(url);
    if (url.endsWith('/latest')) return Response.json(data);
    assert.equal(url,item.browser_download_url);
    return {ok:true,url,body:[bytes]};
  });
  await updates.check();
  assert.equal(updates.view().state,'ready');
  assert.deepEqual(fs.readFileSync(updates.ready),bytes);
  fs.writeFileSync(updates.ready,'altered');
  assert.equal(updates.install(false),false);
  assert.equal(updates.view().state,'failed');
  assert.equal(calls.length,2);
});

test('Notify skips download, Off persists across restarts and still allows manual checks', async t=>{
  const dir = profile(t);
  const updates = new Updates(dir,()=>{});
  const fetch = t.mock.method(globalThis,'fetch',async ()=>Response.json(data));
  updates.setMode('off');
  const restored = new Updates(dir,()=>{});
  restored.start();
  t.after(()=>clearInterval(restored.timer));
  assert.equal(fetch.mock.callCount(),0);
  await restored.check();
  assert.equal(restored.view().state,'found');
  restored.setMode('notify');
  assert.equal(new Updates(dir,()=>{}).view().mode,'notify');
  assert.equal(fetch.mock.callCount(),1);
  assert.equal(restored.install(false),false);
});

test('version click joins a check, stages one installer and keeps automatic updates off', async t => {
  const dir = profile(t);
  const updates = new Updates(dir,()=>{});
  updates.setMode('off');
  const fetch = t.mock.method(globalThis,'fetch',async url=>{
    if (url.endsWith('/latest')) return Response.json(data);
    assert.equal(url,item.browser_download_url);
    return {ok:true,url,body:[bytes]};
  });
  const pending = updates.check();
  await Promise.all([updates.check(true), updates.check(true), pending]);
  await updates.check(true);
  assert.equal(fetch.mock.callCount(),2);
  assert.equal(updates.view().state,'ready');
  assert.equal(updates.notesUrl(),'https://github.com/MerrickBro/Roblox-Asset-Downloader/releases/tag/'+tag);
  assert.deepEqual(fs.readFileSync(updates.ready),bytes);
  assert.equal(updates.install(false),false);
  assert.equal(new Updates(dir,()=>{}).view().mode,'off');
});

test('version click fetches a previously announced release without rechecking', async t => {
  const updates = new Updates(profile(t),()=>{});
  const fetch = t.mock.method(globalThis,'fetch',async url=>url.endsWith('/latest')
    ? Response.json(data) : {ok:true,url,body:[bytes]});
  updates.setMode('off');
  await updates.check();
  updates.setMode('notify');
  assert.equal(updates.view().state,'found');
  await updates.check(true);
  assert.equal(fetch.mock.callCount(),2);
  assert.equal(updates.view().state,'ready');
  assert.equal(updates.install(false),false);
  assert.equal(updates.view().mode,'notify');
});
