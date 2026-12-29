'use strict';

const fs = require('node:fs');
const path = require('node:path');

function fit(state, areas) {
  if (!state || !areas.length) return;
  const {x,y,width,height} = state;
  if (![x,y,width,height].every(Number.isSafeInteger) || Math.abs(x)>100000 || Math.abs(y)>100000 ||
      width<450 || height<515 || width>32768 || height>32768) return;
  const overlap = area => Math.max(0, Math.min(x+width,area.x+area.width)-Math.max(x,area.x)) *
                          Math.max(0, Math.min(y+height,area.y+area.height)-Math.max(y,area.y));
  const area = areas.reduce((best,next) => overlap(next)>overlap(best) ? next : best);
  const w=Math.min(width,area.width), h=Math.min(height,area.height);
  return {
    x:Math.max(area.x,Math.min(x,area.x+area.width-w)),
    y:Math.max(area.y,Math.min(y,area.y+area.height-h)),
    width:w, height:h
  };
}

function placement(profile, screen) {
  const file = path.join(profile,'window.json');
  let state;
  try { state=JSON.parse(fs.readFileSync(file,'utf8')); } catch {}
  const areas=[screen.getPrimaryDisplay(),...screen.getAllDisplays()].map(d=>d.workArea);
  const bounds=fit(state,areas);
  return {
    options: bounds || {width:720,height:660,useContentSize:true},
    attach(win) {
      let timer, last;
      function save() {
        clearTimeout(timer);
        if (win.isDestroyed() || win.isFullScreen()) return;
        try {
          if (!win.isMinimized()) last={...win.getNormalBounds(),maximized:win.isMaximized()};
          if (!last) return;
          fs.writeFileSync(file+'.tmp',JSON.stringify(last));
          fs.renameSync(file+'.tmp',file);
        } catch {} // Allow running with a read-only profile.
      }
      for (const event of ['move','resize','maximize','unmaximize']) {
        win.on(event,()=>{
          if (win.isMinimized() || win.isFullScreen()) return;
          last={...win.getNormalBounds(),maximized:win.isMaximized()};
          clearTimeout(timer);
          timer=setTimeout(save,250);
        });
      }
      win.on('minimize',save);
      win.on('close',save);
      win.once('ready-to-show',()=>{
        if (bounds && state.maximized===true) win.maximize();
        win.show();
      });
    }
  };
}

module.exports={placement,fit};
