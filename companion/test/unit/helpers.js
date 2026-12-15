// Test helpers: every test uses a fresh fake HOME under the scratchpad (never the real dotfiles).
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = process.env.NTT_TEST_ROOT || '/private/tmp/claude-501/s/606934281439/scratchpad/comp_home';
function fakeHome(name) {
  const h = path.join(ROOT, name + '-' + process.pid);
  fs.rmSync(h, { recursive: true, force: true }); fs.mkdirSync(h, { recursive: true });
  return fs.realpathSync(h);
}
module.exports = { fakeHome, ROOT };
