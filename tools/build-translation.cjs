// Node 24, no package install. Run with --check in CI.
const fs = require('node:fs');
const path = require('node:path');
const {stripTypeScriptTypes} = require('node:module');
const {Script} = require('node:vm');
const root = path.resolve(__dirname, '..');
for (const name of ['docs-hub', 'tr-panel', 'tr-intake', 'tr-stats', 'tr-engine', 'tr-export']) {
  const ts = path.join(root, 'src/crm', name + '.ts');
  const js = path.join(root, 'mobile/crm', name + '.js');
  const code = stripTypeScriptTypes(fs.readFileSync(ts, 'utf8')).replace(/[ \t]+$/gm, '');
  new Script(code, {filename: js});
  if (code === fs.readFileSync(js, 'utf8')) continue;
  if (process.argv.includes('--check')) throw Error('Несъответствие в ' + js);
  fs.writeFileSync(js, code);
}

// The language detector is a static, local dependency. Rebuilding the vendor
// file is optional and separate from the TypeScript build and offline checks.
const target=path.join(root,'mobile/crm/vendor');
const bundle=path.join(target,'eld-2.1.1-xs.js');
const notice=path.join(target,'eld-2.1.1-LICENSE.txt');
if (process.argv.includes('--vendor')) {
  const paths=[process.env.TR_BUILD_DEPS || root];
  const project=path.resolve(paths[0],'node_modules/eld');
  const entry=path.join(project,'src/entries/static.extrasmall.js');
  const esbuild=require(require.resolve('esbuild',{paths}));
  if (require(path.join(project,'package.json')).version!=='2.1.1' || esbuild.version!=='0.25.12') {
    throw Error('Нужни са eld@2.1.1 и esbuild@0.25.12.');
  }
  fs.mkdirSync(target,{recursive:true});
  esbuild.buildSync({
    entryPoints:[entry],outfile:bundle,platform:'browser',format:'esm',target:'es2020',
    charset:'utf8',logLevel:'silent',bundle:true,minify:true,legalComments:'none',
    banner:{js:'/*! ELD 2.1.1 (XS) · Copyright 2023–2025 Nito T.M. · Apache-2.0, see eld-2.1.1-LICENSE.txt. Bundled and minified with esbuild 0.25.12. */'}
  });
  fs.copyFileSync(path.join(project,'LICENSE'),notice);
}

if (process.argv.includes('--check') || process.argv.includes('--vendor')) {
  const {createHash}=require('node:crypto');
  for(const [file,expected] of [
    [bundle,'f5a618ab4b9771e507954c67b719469393472703b196a6a0f26afb5c71aa6516'],
    [notice,'15a78c262700061d71622488f313a99112cc11b5d26b3de3f74558ded8524431']
  ]) {
    if(createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==expected) {
      throw Error('Несъответствие в '+file);
    }
  }
}
