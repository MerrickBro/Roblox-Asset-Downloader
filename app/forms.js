'use strict';

const fs = require('node:fs');
const { randomUUID } = require('node:crypto');

function empty() {
  const entry = () => ({ asset: '', place: '', remember: false, cookie: '' });
  return { version: 1, tab: 'single', single: entry(), bulk: entry() };
}

function text(value) {
  if (typeof value !== 'string') throw Error('Invalid form value');
  return value;
}

// Only the main process can resolve a reference to a remembered cookie.
function normalize(input, previous) {
  if (!['single', 'bulk'].includes(input.tab)) throw Error('Unknown tab');
  const state = empty();
  state.tab = input.tab;
  for (const tab of ['single', 'bulk']) {
    const data = input[tab];
    const remember = data.remember === true;
    const cookie = !remember ? '' : data.useStored === true && previous
      ? previous[tab].cookie : text(data.cookie);
    if (cookie.length > 16384 || /[\r\n\0]/.test(cookie)) throw Error('Invalid cookie');
    state[tab] = { asset: text(data.asset), place: text(data.place), remember, cookie };
  }
  return state;
}

class Forms {
  constructor(file, storage) {
    this.file = file;
    this.storage = storage;
    this.state = empty();
    this.issue = '';
    this.saved = false;
    if (!this.available()) {
      this.issue = 'Windows encryption is unavailable. Entries are temporary.';
      return;
    }
    try {
      const bytes = fs.readFileSync(file);
      const saved = JSON.parse(storage.decryptString(bytes));
      if (saved.version !== 1) throw Error('Unknown format');
      this.state = normalize(saved);
      this.saved = true;
    } catch (e) {
      if (e.code !== 'ENOENT') {
        this.issue = 'Could not read your saved entries. Clear all to start saving again.';
      }
    }
  }

  available() {
    return process.platform === 'win32' && this.storage.isEncryptionAvailable();
  }

  view() {
    const visible = ({ asset, place, remember, cookie }) =>
      ({ asset, place, remember, useStored: !!cookie });
    return {
      tab: this.state.tab, single: visible(this.state.single), bulk: visible(this.state.bulk),
      saved: this.saved, issue: this.issue
    };
  }

  // Write encrypted bytes to a new file first, so a failed save preserves the last good one.
  save(input) {
    if (this.issue) return this.issue;
    const temp = this.file + '.' + randomUUID() + '.tmp';
    try {
      if (!this.available()) throw Error('No encryption');
      const next = normalize(input, this.state);
      const encrypted = this.storage.encryptString(JSON.stringify(next));
      fs.writeFileSync(temp, encrypted, { flag: 'wx', flush: true });
      fs.renameSync(temp, this.file);
      this.state = next;
      this.saved = true;
      return '';
    } catch {
      try { fs.unlinkSync(temp); } catch {}
      return 'Changes could not be saved. The previous entries may still be on this PC.';
    }
  }

  clear() {
    try {
      fs.rmSync(this.file, { force: true });
      this.state = empty();
      this.saved = false;
      this.issue = this.available() ? '' : 'Windows encryption is unavailable. Entries are temporary.';
      return { ok: true, state: this.view() };
    } catch {
      return { ok: false, issue: 'Could not remove the saved entries. Please try again.' };
    }
  }
}

module.exports = { Forms };
