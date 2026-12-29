'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const FileType = require('file-type');

const types = {
  Images: ['png','jpg','jpeg','gif','bmp','webp','avif','tif','tiff','ktx','ktx2','dds'],
  Audio: ['ogg','oga','opus','mp3','wav','flac','aac','m4a'],
  Models: ['rbxm','rbxmx','rbxl','rbxlx','obj','fbx','glb','gltf','mesh','stl','blend','ply','dae','3mf','vrm','vox','3ds','usdz'],
  Video: ['mp4','webm','mov','avi']
};
function signature(data) {
  const header=data.subarray(0,12).toString('hex');
  if (header==='ab4b5458203131bb0d0a1a0a') return 'ktx';
  if (header==='ab4b5458203230bb0d0a1a0a') return 'ktx2';
  if (header.startsWith('676c544602000000')) return 'glb';
  const text=data.subarray(0,512).toString().trimStart();
  if (text.startsWith('<roblox!')) return 'rbxm';
  if (/^(?:<\?xml[^>]*>\s*)?<roblox(?:\s|>)/.test(text)) return 'rbxmx';
}

async function modelType(item) {
  const ext=path.extname(item.file).slice(1).toLowerCase();
  if (['ktx','ktx2'].includes(ext) || (types.Models.includes(ext) && ext!=='mesh')) return ext;
  const file=await fs.promises.open(item.file,'r');
  try {
    const {buffer,bytesRead}=await file.read(Buffer.alloc(512),0,512,0);
    return signature(buffer.subarray(0,bytesRead));
  } finally {await file.close();}
}

function category(ext) {
  return Object.keys(types).find(key => types[key].includes(ext.toLowerCase())) || 'Other';
}
const bindings = {download:'Ctrl+Enter',history:'Ctrl+H',settings:'Ctrl+,',folder:'Ctrl+O',retry:'Ctrl+R',bulk:'Ctrl+B',single:'Ctrl+S'};
const choices = [...Object.values(bindings),'Ctrl+D','Ctrl+G','Ctrl+J','Ctrl+K','Ctrl+L','Ctrl+M','Ctrl+P','F2','F3','F4','F5','F6','F7','F8'];
const valid = (v,values) => values.includes(v) ? v : values[0];
function appearance(data) {
  return {theme:valid(data?.theme,['dark','light','system']),accent:valid(data?.accent,['mint','blue','amber'])};
}
function read(file) {
  try {return JSON.parse(fs.readFileSync(file,'utf8'));} catch {return null;}
}
function write(file,data) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp = file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(data),'utf8');
  fs.renameSync(tmp,file);
}

class Library {
  constructor(profile,roaming,downloads) {
    this.file=path.join(profile,'library.json');
    this.shared=path.join(roaming,'MerrickBro','appearance.json');
    this.downloads=downloads;
    const data=read(this.file);
    this.folder=typeof data?.folder==='string' && path.isAbsolute(data.folder) ? data.folder : downloads;
    this.sort=data?.sort===true;
    this.keys={...bindings};
    if (Object.keys(bindings).every(k=>choices.includes(data?.keys?.[k])) &&
        new Set(Object.keys(bindings).map(k=>data.keys[k])).size===Object.keys(bindings).length) {
      for (const k of Object.keys(bindings)) this.keys[k]=data.keys[k];
    }
    this.items=Array.isArray(data?.items) ? data.items.filter(i=>i && typeof i.file==='string' &&
      path.isAbsolute(i.file) && typeof i.key==='string' && /^\d+$/.test(i.id) && Number.isFinite(i.size)).slice(0,500) : [];
    this.retry=null;
    if (['bulk','single'].includes(data?.retry?.tab) && Array.isArray(data.retry.ids) &&
        data.retry.ids.every(id=>typeof id==='string' && /^\d+$/.test(id))) this.retry=data.retry;
  }
  save(){
    const {folder,sort,keys,items,retry}=this;
    write(this.file,{folder,sort,keys,items,retry});
  }
  view(){
    const {folder,sort,keys,items,retry}=this;
    return {folder,sort,keys,choices,items,retry,appearance:appearance(read(this.shared))};
  }
  setFolder(folder){
    if (!path.isAbsolute(folder) || !fs.statSync(folder).isDirectory()) throw Error('Choose a folder');
    this.folder=folder;this.save();
  }
  change(action,value){
    switch(action) {
      case 'appearance': write(this.shared,appearance(value)); return;
      case 'sort': this.sort=value===true;break;
      case 'reset-folder': this.folder=this.downloads;break;
      case 'reset-keys': this.keys={...bindings};break;
      case 'key': {
        if (!Object.hasOwn(bindings,value.action) || !choices.includes(value.key)) throw Error('Unknown shortcut');
        const other=Object.keys(this.keys).find(k=>this.keys[k]===value.key);
        if (other) this.keys[other]=this.keys[value.action];
        this.keys[value.action]=value.key;
        break;
      }
      case 'clear-history': this.items=[];this.retry=null;break;
      case 'forget-retry': this.retry=null;break;
      default: throw Error('Unknown setting');
    }
    this.save();
  }
  record(id,file,size) {
    this.items.unshift({key:randomUUID(),id,file,size,at:Date.now(),ext:path.extname(file).slice(1)});
    this.items.length=Math.min(this.items.length,500);
  }
  complete(tab,ids){
    this.retry=ids?.length ? {tab,ids}:null;
    this.save();
  }
  async item(key) {
    const item=this.items.find(i=>i.key===key);
    if (!item) return null;
    const info=await fs.promises.lstat(item.file).catch(()=>null);
    return info?.isFile() && info.size===item.size ? item : null;
  }
  async preview(key) {
    const item=await this.item(key);
    if (!item) return {error:'File moved, removed or changed.'};
    if (item.size>128*1024*1024) return {error:'Model and texture previews are limited to 128 MB. Use Show in folder.'};
    const model=await modelType(item);
    if (model) return {model};
    if (item.size>32*1024*1024) return {error:'Preview limited to 32 MB. Use Show in folder.'};
    const bytes=await fs.promises.readFile(item.file);
    const kind=await FileType.fromBuffer(bytes).catch(()=>null);
    if (!kind || !['image/jpeg','image/png','image/webp','image/gif','image/bmp',
      'audio/ogg','audio/opus','audio/mpeg','audio/wav','audio/flac','audio/x-wav','audio/mp4'].includes(kind.mime))
      return {error:'No inline preview for this type. Use Show in folder.'};
    return {mime:kind.mime,bytes};
  }
}
module.exports={Library,category,appearance,signature};
