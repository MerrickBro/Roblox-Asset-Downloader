'use strict';

const {spawn}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const readline=require('node:readline');

class Viewer {
  constructor(win,profile) {
    this.win=win;
    this.generation=0;
    this.cache=path.join(profile,'preview-cache');
    // Files opened in the standalone viewer can outlive this window.
    fs.promises.readdir(this.cache).then(names=>{
      for(const name of names) {
        if (!/^[a-f0-9-]{36}\.(glb|rbxm|rbxmx)$/.test(name)) continue;
        const file=path.join(this.cache,name);
        fs.promises.lstat(file).then(stat=>{
          if (stat.isFile() && Date.now()-stat.mtimeMs>86400000) return fs.promises.unlink(file);
        }).catch(()=>{});
      }
    }).catch(()=>{});
  }
  start(request,file,format) {
    const hwnd=this.win.getNativeWindowHandle().readBigUInt64LE().toString();
    const helper=path.join(__dirname,'..','merrick-preview.exe');
    const exe=__dirname.endsWith('.asar') ? helper :
      path.join(__dirname,'../viewer/target/release/merrick-preview.exe');
    const temp=path.join(this.cache,randomUUID()+'.'+(format.startsWith('ktx')?'glb':format));
    fs.mkdirSync(this.cache,{recursive:true});
    const child=spawn(exe,[hwnd,file,format,temp],{windowsHide:true,stdio:['pipe','pipe','ignore']});
    const session=this.current={request,child,temp};
    const send=status=>{
      if (this.current!==session || this.win.webContents.isDestroyed()) return;
      this.win.webContents.send('viewer-status',{request,...status});
    };
    session.send=send;
    const fail=error=>{
      if (!session.failed) send({error});
      session.failed=true;
    };
    child.stdin.on('error',()=>{});
    child.on('error',()=>fail('Cannot start the preview helper.'));
    readline.createInterface({input:child.stdout}).on('line',line=>{
      if (this.current!==session) return;
      let result;
      try {result=JSON.parse(line);} catch {return;}
      if (result.error) return fail(result.error);
      if (result.viewer && (result.path===file || result.path===temp) &&
          path.isAbsolute(result.viewer) && path.basename(result.viewer)==='Model-Viewer.exe') {
        session.viewer=result.viewer;
        session.file=result.path;
        send({canOpen:true,info:result.info});
      }
      if (result.ready) send({ready:true});
    });
    child.on('close',()=>{
      session.closed=true;
      clearTimeout(session.timer);
      fail('The inline preview stopped.');
      if (this.current!==session && !session.opened) fs.promises.unlink(temp).catch(()=>{});
    });
  }
  place(request,rect) {
    const session=this.current;
    if (!session || session.request!==request || !session.child.stdin.writable ||
        !Array.isArray(rect) || rect.length!==4 || !rect.every(Number.isFinite)) return;
    const coords=rect.map(v=>Math.min(32768,Math.max(0,Math.round(v))));
    const line=JSON.stringify(coords);
    if (session.last!==line) session.child.stdin.write(line+'\n');
    session.last=line;
  }
  open(request) {
    const s=this.current;
    if (!s || s.request!==request || !s.viewer) return;
    s.opened=true;
    const external=spawn(s.viewer,[s.file],{detached:true,stdio:'ignore'});
    external.once('error',()=>s.send({error:'Could not open Model-Viewer.'}));
    external.unref();
  }
  stop() {
    this.generation++;
    const session=this.current;
    this.current=null;
    if (!session) return;
    if (session.closed) {
      if (!session.opened) fs.promises.unlink(session.temp).catch(()=>{});
      return;
    }
    session.child.stdin.end();
    // Give the STA time to unload. Bound shutdown if a decoder or COM hangs.
    session.timer=setTimeout(()=>{if (!session.closed) session.child.kill();},2000);
    session.timer.unref();
  }
}

module.exports={Viewer};
