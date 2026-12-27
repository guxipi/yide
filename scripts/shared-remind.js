'use strict';
// 翼德 · 通用件提醒:改到很多地方在用的代码时,告诉模型谁在用、结果要保持不变。只提醒,不拦。
// 名单由项目自己的脚本现查(Extraction 仓的 Tools/CapabilityMap/who_uses.py);项目里没有这个脚本就什么都不做。
// 同一会话、同一个 agent、同一个文件只查一次:第一次改到时提醒,之后不再出声。
// 不想要:.meta/gatekeeper.json 的 suppressed 里加 {"rule":"shared-part"}(可带 glob)。仅用 Node 内置模块。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { readLocalJson, writeLocalJson } = require(path.join(__dirname, 'store.js'));

const RULE = 'shared-part';
const FINDER = path.join('Tools', 'CapabilityMap', 'who_uses.py');
const SEEN = 'shared-seen.json';
const RETRY = 'retry';
const BUDGET_MS = Number(process.env.YIDE_SHARED_BUDGET_MS) || 9000;   // 环境变量只给测试用。hook 总限时 15 秒,给 lint 和启动留余量;一个补丁改多个文件时大家分这 9 秒

// 从被改的文件往上找带名单脚本的项目根(worktree 里也成立,不依赖会话的工作目录)
function projectRoot(file) {
  for (let d = path.dirname(file); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, FINDER))) return d;
    if (path.dirname(d) === d) return null;
  }
}

// files:这次改到的文件(绝对路径)。返回要给模型看的文字,没有就是 ''。
function sharedRemind(input, files) {
  const sid = input.session_id;
  if (typeof sid !== 'string' || !sid) return '';
  const who = sid + '|' + (input.agent_id || '') + '|';
  const seen = readLocalJson(SEEN, {}) || {};
  const deadline = Date.now() + BUDGET_MS;
  const texts = [];
  let dirty = false;
  for (const file of files) {
    if (!/\.cs$/i.test(file) || (seen[who + file] && seen[who + file] !== RETRY)) continue;
    const root = projectRoot(file);
    const left = deadline - Date.now();
    if (!root || left < 500) continue;
    const [cmd, pre] = process.platform === 'win32' ? ['py', ['-3']] : ['python3', []];
    const r = spawnSync(cmd, [...pre, path.join(root, FINDER), '--remind', file], { cwd: root, encoding: 'utf8', timeout: left, windowsHide: true });
    // 冷盘第一次可能超时:记成 RETRY,下次改到再查一次;第二次还超时、或没装 Python,就不再查,不让每次编辑都等
    const slow = r.error && r.error.code === 'ETIMEDOUT';
    seen[who + file] = slow && !seen[who + file] ? RETRY : 1; dirty = true;
    if (r.status === 0 && r.stdout.trim()) texts.push(r.stdout.trim());
  }
  if (dirty) {
    const keys = Object.keys(seen);
    for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete seen[k];
    writeLocalJson(SEEN, seen);
  }
  return texts.join('\n\n');
}

module.exports = { sharedRemind, RULE };
