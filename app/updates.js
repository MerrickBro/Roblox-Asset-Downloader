'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { version } = require('./package.json');

const repo = 'MerrickBro/Roblox-Asset-Downloader';
const name = 'Roblox-Asset-Downloader-Setup-x64.exe';
const period = 3 * 60 * 60 * 1000;
const modes = ['auto', 'notify', 'off'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function newer(candidate, current) {
  const parts = v => /^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/.test(v)
    ? v.split('.').map(Number) : [];
  const a = parts(candidate), b = parts(current);
  if (a.length !== 3 || b.length !== 3 || a.some(n => n > 65535)) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

function release(data, current) {
  const tag = data.tag_name;
  if (data.draft || data.prerelease || typeof tag !== 'string' ||
      !tag.startsWith('v') || !newer(tag.slice(1), current)) return null;
  const item = data.assets?.find(a => a.name === name);
  const url = 'https://github.com/' + repo + '/releases/download/' + tag + '/' + name;
  if (item?.browser_download_url !== url || !/^sha256:[a-f0-9]{64}$/i.test(item.digest) ||
      !Number.isSafeInteger(item.size) || item.size < 2 || item.size > 256 * 1024 * 1024) {
    throw Error('Missing verified Windows installer');
  }
  return { tag, url, size: item.size, hash: item.digest.slice(7).toLowerCase() };
}

async function latest(current = version) {
  const res = await fetch('https://api.github.com/repos/' + repo + '/releases/latest', {
    headers: { 'User-Agent': 'MerrickBro-Asset-Downloader', Accept: 'application/vnd.github+json' },
    redirect: 'error', signal: AbortSignal.timeout(20000)
  });
  if (res.status === 404) return null;
  if (!res.ok) throw Error('Release request failed');
  return release(await res.json(), current);
}

function verify(data, asset) {
  if (data.length !== asset.size || data.readUInt16LE(0) !== 0x5a4d || sha(data) !== asset.hash)
    throw Error('Installer verification failed');
}

async function fetchInstaller(asset) {
  const res = await fetch(asset.url, { signal: AbortSignal.timeout(300000) });
  if (!res.ok || new URL(res.url).protocol !== 'https:') throw Error('Download failed');
  const chunks = [];
  let length = 0;
  for await (const chunk of res.body) {
    length += chunk.length;
    if (length > asset.size) throw Error('Unexpected length');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  verify(bytes, asset);
  return bytes;
}

class Updates {
  constructor(profile, publish) {
    this.publish = publish;
    this.dir = path.join(profile, 'updates');
    this.settings = path.join(this.dir,'preferences.json');
    this.state = 'idle';
    this.mode = 'auto';
    this.checked = 0;
    try {
      const info = JSON.parse(fs.readFileSync(this.settings,'utf8'));
      if (modes.includes(info.mode)) this.mode = info.mode;
      if (info.version === version && Number.isFinite(info.checked)) this.checked = info.checked;
    } catch {}
    // Only remove our own old, named installer files.
    try {
      fs.mkdirSync(this.dir, { recursive:true });
      for (const entry of fs.readdirSync(this.dir,{withFileTypes:true})) {
        if (!entry.isFile() || !/^setup-[a-f0-9]{64}\.exe$/.test(entry.name)) continue;
        const file = path.join(this.dir,entry.name);
        if (Date.now() - fs.statSync(file).mtimeMs > 86400000) fs.unlinkSync(file);
      }
    } catch {}
  }
  save() {
    const { mode, checked } = this;
    try {
      fs.writeFileSync(this.settings+'.tmp', JSON.stringify({ version,mode,checked }));
      fs.renameSync(this.settings+'.tmp',this.settings);
    } catch { return false; }
    return true;
  }
  view() {
    return { version, mode:this.mode, state:this.state, tag:this.found?.tag };
  }
  notesUrl() {
    return 'https://github.com/' + repo + '/releases/tag/' + (this.found?.tag || 'v' + version);
  }
  say(state) {
    this.state = state;
    this.publish(this.view());
  }
  start() {
    const tick = () => {
      const age = Date.now()-this.checked;
      if (this.mode !== 'off' && !this.ready && !this.busy && (age < 0 || age >= period))
        void this.check();
    };
    tick();
    this.timer = setInterval(tick,60000);
    this.timer.unref();
  }
  setMode(mode) {
    if (!modes.includes(mode) || this.busy || this.mode === mode) return;
    this.mode = mode;
    if (mode !== 'auto') this.ready = null;
    if (!this.save()) return this.say('unsaved');
    if (!this.busy) {
      if (mode === 'auto' && this.found && !this.ready) void this.download(false);
      else if (mode !== 'off' && !this.found) void this.check();
      else if (this.ready) this.say('ready');
      else this.say(this.found && mode !== 'off' ? 'found' : 'idle');
    }
  }
  async check(requestDownload = false) {
    if (this.ready) return;
    // Join an in-flight check without starting another request or scheduling a restart.
    if (this.busy) {
      if (requestDownload && this.state === 'checking') this.requestedDownload = true;
      return;
    }
    if (requestDownload && this.found) return this.download(true);
    this.requestedDownload = requestDownload;
    this.busy = true;
    this.say('checking');
    try {
      this.found = await latest();
      this.checked = Date.now();
      // Rediscover pending updates on restart if the app closes mid-download.
      if (!this.found) this.save();
      this.say(this.found ? 'found' : 'latest');
    } catch {
      this.checked = Date.now();
      this.found = null;
      this.say('failed');
    } finally { this.busy = false; }
    const manual = this.requestedDownload;
    this.requestedDownload = false;
    if (this.found && (manual || this.mode === 'auto')) await this.download(manual);
  }
  async download(manual) {
    if (this.busy || !this.found) return false;
    if (this.ready) return true;
    this.busy = true;
    this.say('downloading');
    try {
      const data = await fetchInstaller(this.found);
      if (!manual && this.mode !== 'auto') { this.say('found'); return false; }
      const file = path.join(this.dir,'setup-'+this.found.hash+'.exe');
      if (fs.existsSync(file)) fs.unlinkSync(file);
      fs.writeFileSync(file,data,{flag:'wx'});
      this.ready = file;
      this.say('ready');
      return true;
    } catch {
      this.say('failed');
      return false;
    } finally { this.busy = false; }
  }
  install(reopen) {
    if (!this.ready || (!reopen && this.mode !== 'auto')) return false;
    try {
      verify(fs.readFileSync(this.ready), this.found);
      const args = ['/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/NOCLOSEAPPLICATIONS',
                    '/NORESTARTAPPLICATIONS','/UPDATEPID='+process.pid];
      if (reopen) args.push('/REOPEN=1');
      const child = spawn(this.ready,args,{ detached:true, stdio:'ignore',windowsHide:true });
      child.on('error',()=>this.say('failed'));
      if (!child.pid) throw Error('Could not launch installer');
      child.unref();
      this.ready = null;
      return true;
    } catch { this.ready = null; this.say('failed'); return false; }
  }
}

module.exports = { Updates, newer, release, latest, verify, fetchInstaller, name };
