'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const { category } = require('./library');
const FileType = require('file-type');
const { parse } = require('./src/ids');

const errors = {
  400: 'Roblox rejected this request. Check the IDs.',
  401: 'Roblox requires a valid session for this asset.',
  403: 'Roblox denied access to this asset.',
  404: 'Roblox could not find this asset.',
  409: 'Roblox could not provide this asset right now.',
  429: 'Roblox is rate limiting requests. Try again later.'
};

// Reserve a new file atomically, even if another download picked the same name.
async function saveNew(folder, stem, ext, bytes, signal) {
  for (let n = 0; ; n++) {
    signal?.throwIfAborted();
    const name = stem + (n ? ' (' + n + ')' : '') + '.' + ext;
    const destination = path.join(folder, name);
    let file;
    try { file = await fs.open(destination, 'wx'); }
    catch (e) {
      if (e.code === 'EEXIST') continue;
      throw e;
    }
    try {
      try { await file.writeFile(bytes, { signal }); }
      finally { await file.close(); }
      return name;
    } catch (e) {
      await fs.unlink(destination).catch(() => {});
      throw e;
    }
  }
}

async function extensionOf(data) {
  const magic = data.subarray(0, 8).toString();
  if (magic === '<roblox!') return 'rbxm';
  if (magic.startsWith('<roblox')) return 'rbxmx';
  const type = await FileType.fromBuffer(data).catch(() => null);
  return type && /^[a-z0-9]{1,12}$/i.test(type.ext) ? type.ext : 'bin';
}

async function retrieve(id, place, cookie, signal) {
  let url = new URL('https://assetdelivery.roblox.com/v1/asset?id=' + id);
  const headers = { 'User-Agent': 'Roblox/WinInet' };
  if (cookie) headers.Cookie = '.ROBLOSECURITY=' + cookie;
  if (place) headers['Roblox-Place-Id'] = place;

  // The session is sent only to the original Roblox endpoint, never to redirect targets.
  for (let redirect = 0; redirect <= 5; redirect++) {
    const reply = await fetch(url, {
      headers: redirect ? {} : headers, signal, redirect: 'manual'
    });
    if (reply.ok) {
      const data = Buffer.from(await reply.arrayBuffer());
      if (!data.length) return { error: 'Roblox returned an empty file.' };
      return { data };
    }
    await reply.body?.cancel();
    if (![301, 302, 303, 307, 308].includes(reply.status)) {
      return { status: reply.status, error: errors[reply.status] || 'Roblox returned HTTP ' + reply.status + '.' };
    }
    const next = reply.headers.get('location');
    if (!next) break;
    url = new URL(next, url);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/(^|\.)(roblox|rbxcdn)\.com$/i.test(url.hostname)) break;
  }
  return { error: 'Roblox returned an unexpected download link.' };
}

async function runDownload(request, forms, folder, signal, report, library) {
  const { tab, asset, place } = request;
  if (!['single', 'bulk'].includes(tab)) throw Error('Invalid mode');
  const bulk = tab === 'bulk';
  const assets = parse(asset, 'asset', bulk);
  const places = parse(place, 'place', bulk);
  if (assets.error || places.error) return { error: assets.error || places.error };
  const cookie = (request.useStored === true ? forms.state[tab].cookie : request.cookie).trim();
  if (cookie.length > 16384 || /[^\x21-\x7e]|;/.test(cookie)) {
    return { error: 'Check the Roblox cookie. Enter just the value, without spaces or other cookies.' };
  }

  try {
    const info=await fs.stat(folder);
    if (!info.isDirectory()) throw Error();
  } catch {return {error:'Download folder unavailable. Choose a folder in Settings.'};}
  const failed = [];
  const sort = library?.sort;
  const total = assets.ids.length;
  let saved = 0, lastName = '', problem = '', list = '', stopped = false;
  for (const id of assets.ids) {
    if (signal.aborted) break;
    report({ total, current: saved + failed.length + 1, id });
    let result;
    for (const placeId of places.ids.length ? places.ids : ['']) {
      if (signal.aborted) break;
      const timeout = AbortSignal.timeout(30000);
      try {
        result = await retrieve(id, placeId, cookie, AbortSignal.any([timeout, signal]));
      } catch {
        result = { error: timeout.aborted ? 'The download timed out.' : 'Could not reach Roblox. Check your connection.' };
      }
      // Respect rate limits. Only try the next supplied place for a place-specific failure.
      if (![403, 404, 409].includes(result.status)) break;
    }
    if (signal.aborted) break;
    if (result.data) {
      try {
        const ext = await extensionOf(result.data);
        const target = sort ? path.join(folder,category(ext)) : folder;
        if (sort) await fs.mkdir(target,{recursive:true});
        lastName = await saveNew(target, id, ext, result.data, signal);
        library?.record(id,path.join(target,lastName),result.data.length);
        saved++;
        continue;
      } catch {
        if (signal.aborted) break;
        result = { error: 'Could not write to Downloads. Check folder permissions and free space.', stop: true };
      }
    }
    failed.push(id);
    problem = result.error;
    if (result.status === 429 || result.stop) {
      stopped = true;
      break;
    }
  }

  if (bulk && failed.length) {
    try { list = await saveNew(folder, 'FailedAssets_' + Date.now(), 'txt', failed.join('\r\n')); }
    catch { list = ''; }
  }
  const remaining=failed.concat(assets.ids.slice(saved+failed.length));
  let unsaved=false;
  try {library?.complete(tab,remaining);} catch {unsaved=true;}
  return { saved, total, lastName, unsaved, failed: failed.length, problem, list, stopped, cancelled: signal.aborted };
}

module.exports = { runDownload };
