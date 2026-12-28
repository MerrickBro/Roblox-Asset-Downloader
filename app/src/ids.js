'use strict';

const assetIds = (() => {
  function readId(token, type) {
    let value = token;
    if (/^rbxassetid:\/\//i.test(token) && type === 'asset') {
      value = token.slice('rbxassetid://'.length);
    } else if (!/^\d+$/.test(token)) {
      let url;
      try { url = new URL(/^https?:\/\//i.test(token) ? token : 'https://' + token); }
      catch { return null; }
      if (!/(^|\.)roblox\.com$/i.test(url.hostname) || url.username || url.password) return null;
      const path = type === 'place'
        ? /\/games\/(\d+)(?:\/|$)/i
        : /\/(?:library|catalog|asset|assets|item)\/(\d+)(?:\/|$)/i;
      const id = url.pathname.match(path)?.[1];
      const key = type === 'place' ? 'placeid' : 'id';
      value = id ?? Array.from(url.searchParams).find(([k]) =>
        k.toLowerCase() === key || (type === 'asset' && k.toLowerCase() === 'assetid'))?.[1];
    }
    if (!value || !/^\d{1,20}$/.test(value) || /^0+$/.test(value)) return null;
    return value.replace(/^0+/, '');
  }

  function parse(input, type, bulk) {
    if (bulk) {
      // Extract runs independently so punctuation or words never join two IDs.
      // Keep strings even for IDs longer than JavaScript's exact integer range.
      const matches = input.match(/\d{6,}/g) || [];
      const ids = [...new Set(matches)];
      const result = { ids, duplicates: matches.length - ids.length };
      if (type === 'asset' && !ids.length) {
        result.error = 'No asset IDs found. Paste text with at least one number of 6 or more digits.';
      }
      return result;
    }
    const name = type === 'place' ? 'Place' : 'Asset';
    const trimmed = input.trim();
    if (!trimmed) {
      if (type === 'place') return { ids: [] };
      return { error: 'Enter an asset ID or a Roblox link.' };
    }
    const id = readId(trimmed, type);
    if (!id) return { error: name + ' ID is invalid. Use a number or a Roblox link.' };
    return { ids: [id], duplicates: 0 };
  }
  return { parse };
})();

if (typeof module !== 'undefined') module.exports = assetIds;
