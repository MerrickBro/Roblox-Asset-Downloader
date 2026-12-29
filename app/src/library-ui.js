'use strict';

const settingsPanel=get('settings'), historyPanel=get('history');
const keyNames={download:'Download',history:'History',settings:'Settings',folder:'Open folder',retry:'Retry',bulk:'Bulk',single:'Single'};
const systemLight=matchMedia('(prefers-color-scheme: light)');
let previewUrl, selectedKey, previewRequest=0;

function applyAppearance(value){
  if (!value) return;
  document.documentElement.dataset.theme=value.theme==='system' ? (systemLight.matches?'light':'dark') : value.theme;
  document.documentElement.dataset.accent=value.accent;
  get('theme').value=value.theme;
  get('accent').value=value.accent;
}
function feedback(text){
  const current=document.querySelector('dialog.tools[open] .feedback');
  if (current) current.textContent=text;
  else if (text) message('error',text);
}
function drawBindings(){
  const list=get('bindings');
  for(const [action,label] of Object.entries(keyNames)){
    let select=get('key-'+action);
    if(!select){
      const row=document.createElement('label');
      select=document.createElement('select');
      select.id='key-'+action;
      for(const key of libraryState.choices) select.add(new Option(key,key));
      select.addEventListener('change',()=>loadLibrary('key',{action,key:select.value}));
      row.append(label,select);list.append(row);
    }
    select.value=libraryState.keys[action];
  }
}
async function loadLibrary(action='view',value){
  try {
    const state=action==='drop-folder' ? await api.dropFolder(value) : await api.library(action,value);
    if (!state || state.error) return feedback(state?.error || 'Settings unavailable.');
    libraryState=state;
    applyAppearance(state.appearance);
    get('folderPath').textContent=state.folder;
    get('openFolder').title=state.folder;
    get('sortFiles').checked=state.sort;
    get('retryRow').hidden=!state.retry;
    const count=state.retry?.ids.length || 0;
    get('retryDetail').textContent=count+' unsaved '+(count===1?'ID':'IDs');
    get('retry').title='Retry unsaved IDs using current '+(state.retry?.tab||'')+' tab settings';
    drawBindings();
    updateAction();
    if (action!=='view') feedback('Saved locally');
    return true;
  } catch {feedback('Could not load local preferences.');}
}
async function syncAppearance(){
  if (!libraryState) return;
  const value=await api.library('appearance-read');
  if (value?.theme && value.accent) {
    libraryState.appearance=value;
    applyAppearance(value);
  }
}
window.addEventListener('focus',syncAppearance);
systemLight.addEventListener('change',syncAppearance);
setInterval(()=>{if (!document.hidden) void syncAppearance();},2500);
get('chooseFolder').onclick=()=>loadLibrary('folder');
get('resetFolder').onclick=()=>loadLibrary('reset-folder');
get('resetKeys').onclick=()=>loadLibrary('reset-keys');
get('sortFiles').onchange=()=>loadLibrary('sort',get('sortFiles').checked);
for (const id of ['theme','accent']) get(id).onchange=()=>loadLibrary('appearance',{theme:get('theme').value,accent:get('accent').value});
for(const panel of [historyPanel,settingsPanel]){
  panel.querySelector('.close').onclick=()=>panel.close();
}
get('settingsButton').onclick=()=>{
  if(busy) return;
  flush();settingsPanel.showModal();settingsPanel.scrollTop=0;
  feedback('');void loadLibrary();
};
get('retry').onclick=()=>{
  const retry=libraryState?.retry;
  if (!retry || busy) return;
  flush();
  void startDownload({tab:retry.tab,...values(retry.tab),asset:retry.ids.join('\n')});
};
get('forgetRetry').onclick=()=>loadLibrary('forget-retry');

let viewingModel=false;
function placeModel(){
  if (!viewingModel || !historyPanel.open) return;
  const rect=get('preview').getBoundingClientRect(), panel=historyPanel.getBoundingClientRect();
  const coords=[Math.max(rect.left,panel.left),Math.max(rect.top,panel.top),
                Math.min(rect.right,panel.right),Math.min(rect.bottom,panel.bottom)];
  api.viewer('place',previewRequest,coords[2]>coords[0] && coords[3]>coords[1] ?
    coords.map(n=>n*window.devicePixelRatio) : [0,0,0,0]);
}
const observer=new ResizeObserver(placeModel);
for (const el of [historyPanel,get('preview')]) observer.observe(el);
window.addEventListener('resize',placeModel);
historyPanel.addEventListener('scroll',placeModel,true);
get('modelOpen').onclick=()=>api.viewer('open',previewRequest);
api.onViewer(status=>{
  if (status.request!==previewRequest || !historyPanel.open) return;
  if (status.canOpen) {
    get('modelOpen').hidden=false;
    if(status.info) get('fileMeta').textContent=status.info+'  //  '+get('fileMeta').textContent;
    placeModel();
  }
  if (status.ready) get('preview').replaceChildren();
  if (status.error) get('preview').textContent=status.error;
});

function stopPreview(){
  viewingModel=false;
  api.viewer('stop');
  get('modelOpen').hidden=true;
  previewRequest++;
  const audio=get('preview').querySelector('audio');
  if(audio){audio.pause();audio.removeAttribute('src');audio.load();}
  get('preview').replaceChildren();
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl=null;
}
function fileSize(bytes){
  return bytes>=1048576 ? (bytes/1048576).toFixed(1)+' MB' : Math.max(1,Math.round(bytes/1024))+' KB';
}
async function chooseItem(item){
  stopPreview();
  const request=previewRequest;
  selectedKey=item.key;
  for (const el of get('items').children) el.setAttribute('aria-pressed',String(el.dataset.key===selectedKey));
  const preview=get('preview');
  preview.textContent='Loading preview…';
  get('fileDetails').textContent=item.file;
  get('fileDetails').title=item.file;
  get('fileMeta').textContent=fileSize(item.size)+'  //  '+new Date(item.at).toLocaleDateString();
  get('fileMeta').title=new Date(item.at).toLocaleString();
  get('reveal').hidden=false;
  const result=await api.library('preview',{key:item.key,request}).catch(()=>null);
  if(request!==previewRequest || !historyPanel.open) return;
  if (result?.model) {
    viewingModel=true;
    placeModel();
    return;
  }
  if(!result?.bytes) {
    preview.textContent=result?.error||'Preview unavailable.';
    return;
  }
  previewUrl=URL.createObjectURL(new Blob([result.bytes],{type:result.mime}));
  const media=document.createElement(result.mime.startsWith('audio/')?'audio':'img');
  if (media.tagName==='AUDIO') {
    media.controls=true;
    media.volume=.3;
    media.preload='metadata';
  } else media.alt='Preview of '+item.id;
  media.onerror=()=>{if (request===previewRequest) preview.textContent='Cannot display this file.';};
  media.src=previewUrl;
  preview.replaceChildren(media);
}
function renderHistory(){
  const query=get('filter').value.trim().toLowerCase();
  const entries=libraryState.items.filter(item=>item.file.split(/[\\/]/).pop().toLowerCase().includes(query));
  const list=get('items');
  list.replaceChildren();
  for (const item of entries){
    const row=document.createElement('button');
    row.dataset.key=item.key;
    const name=document.createElement('span'),info=document.createElement('small');
    name.textContent=item.file.split(/[\\/]/).pop();
    info.textContent=fileSize(item.size)+'  /  '+new Date(item.at).toLocaleDateString();
    row.append(name,info);
    row.onclick=()=>chooseItem(item);
    list.append(row);
  }
  if(entries.length) void chooseItem(entries.find(i=>i.key===selectedKey)||entries[0]);
  else {
    stopPreview();
    list.textContent=query ? 'No matching files.' : 'No downloads yet.';
    get('preview').textContent='Select a download to preview it.';
    get('fileDetails').textContent='';
    get('fileDetails').title='';
    get('fileMeta').textContent='';
    get('reveal').hidden=true;
  }
}
get('historyButton').onclick=async()=>{
  if (busy) return;
  flush();historyPanel.showModal();feedback('');
  get('filter').value='';
  if(await loadLibrary() && historyPanel.open) renderHistory();
};
get('filter').oninput=renderHistory;
get('reveal').onclick=async()=>{
  const result=await api.library('show',selectedKey);
  feedback(result.error||'');
};
get('forgetHistory').onclick=async()=>{
  if (get('forgetHistory').textContent!=='Confirm clear'){
    get('forgetHistory').textContent='Confirm clear';
    return;
  }
  get('forgetHistory').textContent='Clear history';
  if(await loadLibrary('clear-history')) renderHistory();
};
historyPanel.addEventListener('close',()=>{
  stopPreview();get('forgetHistory').textContent='Clear history';
});
document.addEventListener('keydown',event=>{
  if (!libraryState || busy || event.repeat || event.isComposing || event.altKey || event.shiftKey || event.metaKey ||
      document.querySelector('dialog[open]')) return;
  const key=(event.ctrlKey?'Ctrl+':'')+(event.key.length===1?event.key.toUpperCase():event.key);
  const action=Object.keys(libraryState.keys).find(name=>libraryState.keys[name]===key);
  if (!action) return;
  event.preventDefault();
  if(action==='download') form.requestSubmit();
  else if (action==='retry' && libraryState.retry) get('retry').click();
  else if (action!=='retry') get(({history:'historyButton',settings:'settingsButton',folder:'openFolder'})[action]||action).click();
});
document.addEventListener('dragover',event=>{
  event.preventDefault();
  if (busy) return;
  document.body.classList.add('dropping');
  event.dataTransfer.dropEffect='copy';
});
document.addEventListener('dragleave',event=>{
  if (!event.relatedTarget) document.body.classList.remove('dropping');
});
document.addEventListener('drop',async event=>{
  event.preventDefault();
  document.body.classList.remove('dropping');
  if(busy || document.querySelector('dialog[open]:not(#settings)')) return;
  const files=Array.from(event.dataTransfer.files);
  const entries=Array.from(event.dataTransfer.items).map(i=>i.webkitGetAsEntry?.());
  if (files.length===1 && entries[0]?.isDirectory){
    if(await loadLibrary('drop-folder',files[0])) {
      if(!settingsPanel.open) message('success','Saving to '+libraryState.folder);
    }
    return;
  }
  if (settingsPanel.open) return feedback('Drop a folder here. Drop ID lists on the main window.');
  try{
    let text=event.dataTransfer.getData('text/plain')||event.dataTransfer.getData('text/uri-list');
    if (files.length){
      if(files.some(f=>!/\.(txt|csv)$/i.test(f.name)) || files.reduce((n,f)=>n+f.size,0)>2*1024*1024)
        return feedback('Drop a folder or up to 2 MB of TXT or CSV files.');
      text=(await Promise.all(files.map(f=>f.text()))).join('\n');
    }
    if (busy || text.length>2*1024*1024) return feedback('Use a smaller ID list.');
    const place=event.target===fields.bulk.place || event.target===fields.single.place;
    const ids=assetIds.parse(text,place?'place':'asset',true).ids;
    if(!ids.length) return feedback('No numbers with 6 or more digits found.');
    selectTab('bulk');
    const field=place?fields.bulk.place:fields.bulk.asset;
    field.value=[field.value.trimEnd(),...ids].filter(Boolean).join('\n');
    field.dispatchEvent(new Event('input'));flush();field.focus();
  }catch{feedback('Unable to read the dropped file.');}
});
void loadLibrary();
