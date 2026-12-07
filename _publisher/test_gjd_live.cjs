// Check the rendered deliverable, not just the tracker template.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(process.argv[2] || path.join(__dirname, '../gjd/index.html'), 'utf8');
const fn = html.match(/^function lZ\([\s\S]*?(?=^function )/m);
assert.ok(fn, 'Missing live volume indicator');
const context = vm.createContext({});
vm.runInContext(fn[0], context, {timeout: 1000});
assert.equal(context.lZ(100, 0, undefined), null);
assert.equal(context.lZ(100, 1, {avg:100, mu:[1], sd:[0.5]}), null);
assert.equal(context.lZ(150, 0, {avg:100, mu:[1], sd:[0.5]}), 1);
console.log('Rendered GJD missing-baseline regression check passed');
