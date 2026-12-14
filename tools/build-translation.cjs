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
