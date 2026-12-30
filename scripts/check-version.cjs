'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const json = file => JSON.parse(read(file));
const pkg = json('package.json');
const v = pkg.version;
assert.match(v, /^\d+\.\d+\.\d+$/);
const lock = json('package-lock.json');
const product = pkg.name.split('-')[0];
const name = product[0].toUpperCase()+product.slice(1);
const description = name+' Standalone v'+v+' Stable';
assert.equal(pkg.description, description);
assert.equal(lock.version,v);
assert.equal(lock.packages[''].version,v);
assert.equal(lock.packages[''].description,description);
for (const file of ['tauri.conf.json','tauri.release.conf.json'])
  assert.equal(json('src-tauri/'+file).version,v,file);
const cargo = read('src-tauri/Cargo.toml').split(/^\[(?!package\])/m)[0];
assert.ok(cargo.includes('version = "'+v+'"') && cargo.includes('description = "'+description+'"'));
assert.ok(read('src-tauri/Cargo.lock').replace(/\r/g,'').includes('name = "'+pkg.name+'"\nversion = "'+v+'"'));
for (const file of ['BUILD-DEV.ps1','BUILD-RELEASE.ps1','MAKE-FINAL-RELEASE.ps1',
  'START-HERE.txt','README.md','RELEASE-CHECKLIST.md','RELEASE_NOTES_v'+v+'_STABLE.md']) {
  const versions = read(file).match(/\b[vV]?\d+\.\d+\.\d+\b/g) || [];
  assert.equal(versions[0]?.replace(/^v/i,''),v,file);
}
assert.ok(read('MAKE-FINAL-RELEASE.ps1').includes(name+'_v'+v+'_Update.zip'));
console.log(description+' version checks passed');
