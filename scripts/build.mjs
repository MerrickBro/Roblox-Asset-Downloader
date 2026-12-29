import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createPackage, extractFile, listPackage } from '@electron/asar';
import * as re from 'resedit';
import assert from 'node:assert/strict';

process.chdir(path.resolve(import.meta.dirname, '..'));
const version = process.env.APP_VERSION || fs.readFileSync('VERSION', 'utf8').trim();
assert(/^\d+\.\d+\.\d+$/.test(version));
const parts = version.split('.').map(Number);
assert(parts.every(n => n <= 65535));
const name = "Merrick's Asset Downloader";
const exeName = name + '.exe';
const electron = '45.8.2';
const zip = 'electron-v' + electron + '-win32-x64.zip';
const archive = 'build/' + zip;
const expected = '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3';

fs.mkdirSync('build', {recursive:true});
if (!fs.existsSync(archive)) {
  execFileSync('curl.exe', ['-fsSL', '--retry', '3', '-o', archive + '.part',
    'https://github.com/electron/electron/releases/download/v' + electron + '/' + zip]);
  fs.renameSync(archive + '.part', archive);
}
assert.equal(createHash('sha256').update(fs.readFileSync(archive)).digest('hex'), expected,
  'Unexpected Electron checksum. Remove the cached archive and try again.');
// Never overlay files from another version into a release.
for (const dir of ['build/runtime', 'build/app', 'payload']) {
  if (fs.existsSync(dir)) {
    const target = path.resolve(dir);
    assert.equal(fs.realpathSync(target), target);
    fs.rmSync(target, {recursive:true});
  }
  fs.mkdirSync(dir);
}
execFileSync('tar.exe', ['-xf', archive, '-C', 'build/runtime']);
const runtime = 'build/runtime/';
const source = 'build/app/';
for (const file of ['index.js','window-state.js','viewer.js','library.js','updates.js','forms.js','downloads.js','style.css',
                    'asset.ico','fonts','node_modules','src']) {
  fs.cpSync('app/'+file, source+file, {recursive:true});
}
fs.copyFileSync('LICENSE', source+'LICENSE');
const pkg = JSON.parse(fs.readFileSync('app/package.json','utf8'));
pkg.version = version;
fs.writeFileSync(source+'package.json', JSON.stringify(pkg,null,2)+'\n');
fs.mkdirSync('payload/resources');
fs.copyFileSync('viewer/target/release/merrick-preview.exe','payload/resources/merrick-preview.exe');
fs.copyFileSync('viewer/RoExtract-LICENSE.txt','payload/LICENSE.RoExtract.txt');
fs.copyFileSync('viewer/texture2ddecoder-LICENSE.txt','payload/LICENSE.texture2ddecoder.txt');
const output='payload/resources/app.asar';
await createPackage(source, output);
for (const entry of listPackage(output)) {
  const target = path.join(source,entry);
  assert(!/forms-v1\.bin|testdata|local state|preferences\.json|\.log$|\.tmp$/i.test(entry), entry);
  if (fs.statSync(target).isFile()) assert(fs.readFileSync(target).equals(extractFile(output,entry.slice(1))));
}
const icon = fs.readFileSync('app/asset.ico');
fs.writeFileSync('payload/resources/MerrickAssetDownloader.ico',icon);
for (const file of fs.readdirSync(runtime)) {
  if (['resources','electron.exe','version'].includes(file)) continue;
  fs.cpSync(runtime+file,'payload/'+(file==='LICENSE'?'LICENSE.electron.txt':file), {recursive:true});
}
fs.copyFileSync('LICENSE','payload/LICENSE.txt');
fs.copyFileSync('app/fonts/LICENSE.txt','payload/LICENSE.3270.txt');
const exe = re.NtExecutable.from(fs.readFileSync(runtime+'electron.exe'));
const resources = re.NtExecutableResource.from(exe);
const entries = re.Data.IconFile.from(icon).icons.map(i=>i.data);
assert.equal(entries.length,9);
for (const group of re.Resource.IconGroupEntry.fromEntries(resources.entries))
  re.Resource.IconGroupEntry.replaceIconsForResource(resources.entries,group.id,group.lang,entries);
for (const v of re.Resource.VersionInfo.fromEntries(resources.entries)) {
  v.setFileVersion(...parts,0,1033);
  v.setProductVersion(...parts,0,1033);
  for (const lang of v.getAllLanguagesForStringValues()) {
    v.setStringValues(lang,{
      CompanyName:'MerrickBro', FileDescription:name, InternalName:exeName,
      OriginalFilename:exeName, ProductName:name, FileVersion:version, ProductVersion:version,
      LegalCopyright:'Based on Roblox Asset Downloader. Copyright 2024 Clay (clay.rip). See LICENSE.txt.'
    });
  }
  v.outputToResourceEntries(resources.entries);
}
resources.outputResource(exe);
fs.writeFileSync('payload/'+exeName, Buffer.from(exe.generate()));
const check = re.NtExecutableResource.from(re.NtExecutable.from(fs.readFileSync('payload/'+exeName)));
assert.equal(re.Resource.IconGroupEntry.fromEntries(check.entries)[0].icons.length,9);
fs.writeFileSync('payload/runtime-version.txt', 'Electron '+electron+'\r\n');
console.log(name+' '+version+' packaged and verified.');
