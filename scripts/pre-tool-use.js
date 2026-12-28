#!/usr/bin/env node
// 翼德 PreToolUse hook(权限层)。顺序固定:
//   1) 硬拦截(deny):读 .meta/hook-rules.json 正则,命中即 deny —— "记过的错绝不再犯"里唯一能真 block 的一环。
//   1a) 不可撤销操作(随插件发的默认规则 irreversible-defaults.json):打印密钥文件默认硬拦,
//       强推/reset --hard/删分支/合 PR/发包等默认提醒一次(原样再提交就放行)。模式见 gate-defaults.json 的 irreversible。
//   1d) ER 代码规矩:改 ER 游戏代码前要先查过能力地图,没查过拦下(有次数上限,见 er-code-rule.js)。
//   1e) 轮询闸:会话在前台 sleep 干等的命令,原样改成后台跑(见 wait-gate.js)。只改 run_in_background,不带放行,权限照常审。
//   2) 自动放行(allow):只读/导航类安全操作免审批,治"勾哥每天开 Claude 一堆 approval"。
// 安全模型:
//   - deny 永远先跑;且 settings.json 里的 deny 规则也优先于本 hook 的 allow(deny-first,谁都盖不过)。
//   - 只放"确定安全"的(只读/导航);Write/Edit 永不在此放行(那正是翼德的把关价值)。
//   - 任何拿不准 → 不输出(defer),回落到 Claude 正常审批流程;宁可让勾哥点一下,绝不误放危险操作。
//   - 默认白名单烤在本文件;可被 ~/.yide/.meta/allow-rules.json 覆盖/扩展(勾哥可调)。
//   - 改写闸 / skill 闸 / 不可撤销操作的阈值、关键词和模式(block/remind/off)在 gate-defaults.json,可被 .meta/gates.json 覆盖(见 gates.js)。
//     改写闸 / skill 闸默认 remind:第一次拦下说明理由,原样再提交就放行。hook-rules.json 的硬拦截不受这里影响。
// 仅用 Node 内置模块。
'use strict';
const fs = require('fs');
const path = require('path');
const { brainDir } = require(path.join(__dirname, 'lib.js'));
const host = require(path.join(__dirname, 'host.js'));
const { readCodexTurn } = require(path.join(__dirname, 'codex-turn.js'));
const gates = require(path.join(__dirname, 'gates.js'));
const words = require(path.join(__dirname, 'cmd-words.js'));
const erCode = require(path.join(__dirname, 'er-code-rule.js'));
const waitGate = require(path.join(__dirname, 'wait-gate.js'));

// 数 apply_patch 信封里对代码文件删掉的旧行:Update 块里 - 开头的行;Delete File 按现有文件行数算。
// codeExtRe 来自 gates.json 的 rewrite.codeExt(默认就是以前的 CODE_EXT_RE)。
function rewriteSize(command, cwd, codeExtRe) {
  const out = { removed: 0, files: [] };
  if (typeof command !== 'string') return out;
  let cur = null;
  for (const line of command.split(/\r?\n/)) {
    const m = line.match(/^\*\*\*\s+(Update|Add|Delete)\s+File:\s+(.+?)\s*$/);
    if (m) {
      cur = codeExtRe.test(m[2]) && m[1] !== 'Add' ? m[2] : null;
      if (cur && m[1] === 'Delete') {
        try {
          const p = path.isAbsolute(cur) ? cur : path.join(cwd || process.cwd(), cur);
          out.removed += fs.readFileSync(p, 'utf8').split(/\r?\n/).length;
        } catch {}
        out.files.push(path.basename(cur));
        cur = null;
      } else if (cur) out.files.push(path.basename(cur));
      continue;
    }
    if (cur && /^-/.test(line) && !/^---/.test(line)) out.removed++;
  }
  out.files = [...new Set(out.files)];
  return out;
}

const META = path.join(brainDir(), '.meta');
const RULES = path.join(META, 'hook-rules.json');
const ALLOW = path.join(META, 'allow-rules.json');
const GATES = path.join(META, 'skill-gates.json');
const IRREVERSIBLE = path.join(__dirname, 'irreversible-defaults.json');

// 不可撤销操作规则:读随插件发的默认文件,逐条编译;编译不过、class 不认识的跳过;文件缺失/写坏 → 没有规则。
function loadIrreversible() {
  try {
    const c = JSON.parse(fs.readFileSync(IRREVERSIBLE, 'utf8'));
    const out = [];
    for (const r of (c && Array.isArray(c.rules) ? c.rules : [])) {
      if (!r || typeof r.pattern !== 'string' || (r.class !== 'secrets' && r.class !== 'destructive')) continue;
      try {
        const src = r.pattern.split('{{secretFile}}').join('(?:' + words.SECRET_FILE_SRC + ')');
        out.push({ id: String(r.id || r.pattern), cls: r.class, re: new RegExp(src, typeof r.flags === 'string' ? r.flags : ''), reason: String(r.reason || '') });
      } catch {}
    }
    return out;
  } catch { return []; }
}

// skill 闸默认配置:默认不开任何闸。要开就写 .meta/skill-gates.json({"gates":[...]}),整体覆盖这里。
// 每条闸:{ id, skill, tools: [...], patterns: [...], reason, mode }。mode 可省,省了用 gates.json 的 skill.mode。
// patterns 全部命中(对 command,没有 command 就对全部字符串值)才算这类操作;不写 patterns = 该工具每次都算。
const DEFAULT_SKILL_GATES = [];

// 自动放行默认配置(保守:只读/导航)。可被 .meta/allow-rules.json 覆盖。
const DEFAULT_ALLOW = {
  tools: ['Read', 'Glob', 'Grep', 'NotebookRead', 'BashOutput', 'TodoWrite'],
  bashSafe: ['cd', 'ls', 'pwd', 'cat', 'head', 'tail', 'grep', 'egrep', 'fgrep', 'rg', 'find', 'echo', 'printf', 'which', 'type', 'wc', 'file', 'stat', 'tree', 'dirname', 'basename', 'realpath', 'date', 'whoami', 'hostname', 'uname', 'env', 'sort', 'uniq', 'cut', 'column', 'diff', 'cmp', 'git', 'adb'],
  gitSafe: ['status', 'diff', 'log', 'show', 'branch', 'remote', 'blame', 'rev-parse', 'describe', 'tag', 'ls-files', 'shortlog', 'config', 'cat-file', 'for-each-ref', 'symbolic-ref', 'reflog'],
  adbSafe: ['devices', 'logcat', 'pull', 'get-state', 'bugreport', 'version', 'start-server', 'kill-server'], // 只读/取证;shell·exec-out·install 等不放行(会落到正常审批)

  mcpAllow: ['read', 'get', 'list', 'search', 'console', 'log', 'describe', 'inspect', 'snapshot', 'query', 'info', 'status', 'fetch', 'test', 'find', 'view', 'show', 'count'],
  mcpDeny: ['manage', 'create', 'delete', 'write', 'update', 'modify', 'remove', 'rename', 'move', 'execute', 'exec', 'install', 'build', 'kill', 'stop', 'restart', 'run_command', 'set_', 'add_', 'apply', 'commit', 'push', 'reset', 'checkout', 'clean'],
  // 名字里有这些词就绝不自动放行(哪怕也有 get/list 之类的放行词):碰密钥、合并发布、往外写或发东西。
  // 和 mcpDeny 一样按子串匹配(多拦只是多点一次审批);单独一个键,改 mcpDeny 时不会把它们一起覆盖掉。
  mcpNever: ['secret', 'token', 'credential', 'password', 'key', 'merge', 'delete', 'remove', 'publish', 'deploy', 'push', 'write', 'send', 'create', 'update'],
};

// 这些 git 子命令既有只读查询形态、也有写形态 → 需按参数细分(见 isSafeBash)。
const GIT_WRITE_SUBS = new Set(['config', 'branch', 'tag', 'remote', 'reflog']);
// 显式写标志(即便没有位置参数也算写):删除/移动/复制/增改配置/改上游/清理等。
const GIT_WRITE_FLAGS = /^(-d|-D|--delete|-m|-M|--move|-c|-C|--copy|--add|--unset|--unset-all|--replace-all|-e|--edit|--edit-description|-u|--set-upstream-to|--unset-upstream|--create-reflog|--rename-section|--remove-section|-f|--force|--prune|--expire)$/;

function emit(decision, reason) {
  // Codex 不支持不带 updatedInput 的裸 allow(实测判 hook Failed);放行在 Codex 下就静默 defer,
  // 交给 Codex 自己的审批策略。deny 两边协议相同,照常输出。
  if (decision === 'allow' && host.isCodex()) process.exit(0);
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reason },
  }));
  process.exit(0);
}
function collect(v, out) {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) collect(x, out);
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) collect(v[k], out);
  return out;
}

// Bash 安全判定:整条命令拆成简单命令段(按 | && || ; & 切),每段首词都得在白名单;
// 有命令替换 $()/反引号、或输出重定向 > 即不放行(可能藏写操作/任意命令)。git 还要校验子命令。
function isSafeBash(cmd, conf) {
  if (!cmd || typeof cmd !== 'string') return false;
  if (/\$\(|`/.test(cmd)) return false;   // 命令替换 → 可能藏任意命令
  if (/>/.test(cmd)) return false;        // 输出重定向(写文件)→ 一律不放行(含 2>&1,从严)
  const safe = new Set(conf.bashSafe || []);
  const gitSafe = new Set(conf.gitSafe || []);
  const adbSafe = new Set(conf.adbSafe || []);
  const segs = cmd.split(/\r?\n|\||&&|\|\||;|&(?!&)/).map(s => s.trim()).filter(Boolean);
  if (!segs.length) return false;
  for (const seg of segs) {
    const toks = seg.split(/\s+/).filter(Boolean);
    let i = 0;
    while (i < toks.length && /^\w+=/.test(toks[i])) i++;  // 跳过 VAR=val 前缀赋值
    // 白名单里的启动器(默认只有 env):后面跟着的命令按同样的规矩判;看不全里面命令的(env -S、xargs、sudo)回落审批。
    // 单独一个 env(只打印环境变量)照旧放行。
    // 途经的启动器每个都得在白名单里(npx 会下载并运行包,不在白名单就不能借 env 带进来)。
    let launched = false;
    if (i < toks.length && safe.has(toks[i]) && Object.prototype.hasOwnProperty.call(words.LAUNCHERS, toks[i])) {
      const r = words.skipLaunchers(toks, i);
      if (r.opaque || !r.launchers.every(l => safe.has(l))) return false;
      launched = r.i > i;
      i = r.i;
    }
    if (launched && i >= toks.length) continue;
    const verb = toks[i];
    if (!verb || !safe.has(verb)) return false;
    const rest = toks.slice(i + 1);
    // 读密钥文件(.env、~/.ssh、id_rsa、*.pem…)不自动放行,回落审批;echo/printf 只是打印字面文字,不算读文件。
    if (verb !== 'echo' && verb !== 'printf' && words.split(rest.join(' ')).some(sg => sg.some(w => words.isSecretPath(w.t)))) return false;
    // find/sort 在白名单里,但它们有写形态:find -delete/-exec/-ok/-fprint*/-fls、sort -o(写文件)→ 回落审批
    if (verb === 'find' && rest.some(t => /^-delete$|^-exec|^-ok|^-fprint|^-fls$/.test(t))) return false;
    if (verb === 'sort' && rest.some(t => t === '-o' || /^-o./.test(t) || /^--output/.test(t))) return false;
    if (verb === 'git') {
      let j = i + 1;
      while (j < toks.length && toks[j].startsWith('-')) {
        // -c 键=值 / --config-env / --exec-path=… 能让 git 跑任意命令(core.fsmonitor、core.pager…)→ 回落审批
        if (/^-c/.test(toks[j]) || /^--config-env/.test(toks[j]) || /^--exec-path=/.test(toks[j])) return false;
        if (toks[j] === '-C') j++;
        j++;
      } // 跳过全局选项(-C 带参)
      const sub = toks[j];
      if (!sub || !gitSafe.has(sub)) return false;
      // diff/log/show 的 --output=<文件> 会写文件
      if (toks.slice(j + 1).some(t => /^--output(=|$)/.test(t))) return false;
      // 可写子命令(config/branch/tag/remote/reflog)只在"纯查询"时放行:出现位置参数(分支名/配置值/tag 名/remote 名)
      // 或显式写标志 → 回落审批(git branch <名> 会建分支,撞红线 1:建或切分支先问)。
      if (GIT_WRITE_SUBS.has(sub)) {
        for (let k = j + 1; k < toks.length; k++) {
          const t = toks[k];
          if (!t.startsWith('-')) return false;      // 位置参数 = 写形态(create/set/rename/delete)
          if (GIT_WRITE_FLAGS.test(t)) return false; // 显式写标志(-d/-m/--add/--unset…)
        }
      }
    }
    if (verb === 'adb') {
      let j = i + 1;
      while (j < toks.length && toks[j].startsWith('-')) { if (toks[j] === '-s') j++; j++; } // 跳过 -s <serial>/-d/-e 等选项
      const sub = toks[j];
      if (!sub || !adbSafe.has(sub)) return false; // 只放只读取证子命令;shell/exec-out/install 等落回审批
    }
  }
  return true;
}

// MCP 安全判定:
//   deny 用子串匹配(过拦=defer,安全,故保留 set_/add_/run_command 等前缀语义);
//   allow 必须按 `_` 分词整词命中 —— 否则 'get' 会误命中 forget/budget 把危险工具放行。
function isSafeMcp(tool, conf) {
  const name = String(tool).toLowerCase();
  if ((conf.mcpDeny || []).some(d => name.includes(d))) return false;
  if ((conf.mcpNever || []).some(d => name.includes(d))) return false;
  const toks = new Set(name.split('_').filter(Boolean));
  return (conf.mcpAllow || []).some(a => toks.has(a));
}

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const tool = input.tool_name || '';
  const ti = input.tool_input || {};
  const blob = collect(ti, []).join('\n');
  const sid = typeof input.session_id === 'string' ? input.session_id : '';
  const G = gates.load();

  // 1) 硬拦截(deny 优先)
  if (fs.existsSync(RULES)) {
    let conf = null;
    try { conf = JSON.parse(fs.readFileSync(RULES, 'utf8')); } catch {}
    const rules = conf && Array.isArray(conf.rules) ? conf.rules : [];
    // Codex 改文件只有 apply_patch(补丁信封在 tool_input.command):当作 Write/Edit/MultiEdit 匹配,
    // file_path/notebook_path 取补丁里涉及的全部文件 —— 否则按 Write/Edit 写的红线在 Codex 下全部落空。
    const patch = tool === 'apply_patch' ? host.parseApplyPatch(ti.command) : null;
    const aliases = patch ? ['apply_patch', 'Write', 'Edit', 'MultiEdit'] : [tool];
    const fieldVal = k => (patch && (k === 'file_path' || k === 'notebook_path'))
      ? patch.files.join('\n')
      : (typeof ti[k] === 'string' ? ti[k] : '');
    for (const r of rules) {
      if (!r || !r.pattern) continue;
      const tools = Array.isArray(r.tools) && r.tools.length ? r.tools : ['*'];
      if (!tools.includes('*') && !aliases.some(t => tools.includes(t))) continue;
      let re; try { re = new RegExp(r.pattern); } catch { continue; }
      // fields:只对 tool_input 里这些键的字符串值匹配(如 ["file_path"]),不写则匹配全部字符串值(blob)
      const target = Array.isArray(r.fields) && r.fields.length
        ? r.fields.map(fieldVal).join('\n')
        : blob;
      if (re.test(target)) emit('deny', '🗡️ 翼德拦截:' + (r.reason || ('命中规则 ' + r.pattern)));
    }
  }

  // 1a) 不可撤销操作:只看 Bash / PowerShell 的命令文本(拆段、剥外壳后逐段匹配)。
  //     secrets 类默认 block:密钥进了对话记录就收不回。destructive 类默认 remind:同一会话同一条命令只拦一次,原样再提交放行。
  //     brain 的 hook-rules.json 不受这里影响,照旧永远硬拦。
  const IR = G.irreversible || {};
  if ((tool === 'Bash' || tool === 'PowerShell') && typeof ti.command === 'string') {
    const modeOf = cls => (IR[cls] && gates.MODES.includes(IR[cls].mode)) ? IR[cls].mode : 'off';
    if (modeOf('secrets') !== 'off' || modeOf('destructive') !== 'off') {
      const rules = loadIrreversible();
      const segs = rules.length ? words.commands(ti.command).map(c => words.canonical(c)) : [];
      for (const r of rules) {
        const mode = modeOf(r.cls);
        if (mode === 'off' || !segs.some(sg => r.re.test(sg))) continue;
        if (mode === 'remind' && !gates.remindOnce(sid, 'irreversible|' + gates.hash(ti.command))) continue;
        const tail = r.cls === 'secrets'
          ? '密钥一旦进了对话记录就收不回。需要里面的某个值,请用户自己打开文件看,只把需要的那一项贴过来。'
          : (mode === 'remind'
            ? '这一步做了就撤不回:如果用户这一回合明确要的就是这一步,原样再提交同一条命令就会放行;否则先停下来问用户。'
            : '这一步做了就撤不回,这里配置成了硬拦:请用户自己执行。');
        emit('deny', '🗡️ 翼德不可撤销操作:' + r.reason + tail + (mode === 'remind' && r.cls === 'secrets' ? gates.PRE_REMIND : ''));
      }
    }
  }

  // 1b) Codex 改写闸:一个补丁大面积删改既有代码,而本回合用户没要求重构 → 拦下要它先说明。
  //     治"Codex 不尊重既有开发逻辑、推倒重写"。只数删掉的旧行(新增不算),阈值宽松,只拦明显的推倒。
  //     模式:block=每次拦;remind=同一会话同一个补丁只拦一次(按补丁内容哈希记);off=不管。
  const RW = G.rewrite || {};
  if (host.isCodex() && tool === 'apply_patch' && (RW.mode === 'block' || RW.mode === 'remind')) {
    const r = rewriteSize(ti.command, input.cwd, RW.codeExt);
    if (r.removed >= RW.lines) {
      const turn = readCodexTurn(input.transcript_path);
      const asked = turn && RW.okPrompt.test(turn.userPrompt);
      if (!asked && (RW.mode === 'block' || gates.remindOnce(sid, 'rewrite|' + gates.hash(ti.command)))) {
        emit('deny', `🗡️ 翼德改写闸:这个补丁要删掉/改写 ${r.removed} 行既有代码(${r.files.slice(0, 4).join('、')}),本回合用户没要求重构或重写。` +
          '先读懂现有实现为什么这样写(git log -p、调用方、记忆里的相关拍板),能在原逻辑上增量改就增量改;' +
          '确实需要推倒,停下来向用户说明现有逻辑哪里不能沿用、打算怎么改,等用户同意后再动。' +
          (RW.mode === 'remind' ? gates.PRE_REMIND : ''));
      }
    }
  }

  // 1c) skill 闸:某类操作第一次出现前,本会话必须已经用 Skill 工具加载过指定 skill。
  //     治"规矩写在 skill 里,干活时想不起来加载"(10-31:14 个跑过 Blender 的会话,0 个加载过 reference-replicate)。
  //     只认 transcript 里真实的 Skill 调用;读一遍 SKILL.md 不算。Codex 没有 Skill 工具,跳过。
  //     模式:每条闸自己的 mode 优先,否则用 gates.json 的 skill.mode;remind=每个会话每条闸只拦一次。
  const skillMode = (G.skill && G.skill.mode) || 'off';
  if (!host.isCodex()) {
    let skillGates = DEFAULT_SKILL_GATES;
    try {
      if (fs.existsSync(GATES)) {
        const c = JSON.parse(fs.readFileSync(GATES, 'utf8'));
        if (c && Array.isArray(c.gates)) skillGates = c.gates;
      }
    } catch {}
    let tx = null;
    for (const g of skillGates) {
      if (!g || !g.skill || !Array.isArray(g.tools) || !g.tools.includes(tool)) continue;
      const mode = gates.MODES.includes(g.mode) ? g.mode : skillMode;
      if (mode === 'off') continue;
      const pats = Array.isArray(g.patterns) ? g.patterns : [];
      let hit = !pats.length;
      if (pats.length) {
        const target = typeof ti.command === 'string' ? ti.command : blob;
        hit = pats.every(p => { try { return new RegExp(p, 'i').test(target); } catch { return false; } });
      }
      if (!hit) continue;
      if (tx === null) {
        try { tx = input.transcript_path ? fs.readFileSync(input.transcript_path, 'utf8') : ''; } catch { tx = ''; }
      }
      if (!tx) continue; // 读不到 transcript 就不拦(宁可漏拦,不误伤)
      const name = String(g.skill).replace(/^[^:]+:/, '');
      const loaded = new RegExp('"name":"Skill","input":\\{"skill":"(?:[\\w-]+:)?' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"').test(tx);
      if (!loaded && (mode === 'block' || gates.remindOnce(sid, 'skill|' + String(g.id || g.skill)))) {
        emit('deny', '🗡️ 翼德 skill 闸:' + (g.reason || `这类操作前先用 Skill 工具加载 ${g.skill}。`) +
          (mode === 'remind' ? gates.PRE_REMIND : ''));
      }
    }
  }

  // 1d) ER 代码规矩:要改 ER 游戏代码,这个会话还没查过能力地图 → 拦下给规矩和去处。
  let erDeny = '';
  try { erDeny = erCode.preCheck(input, G); } catch {}
  if (erDeny) emit('deny', erDeny);

  // 1e) 轮询闸:前台干等改成后台跑。不带 permissionDecision,改写后的命令照常走权限审批。
  let wait = null;
  try { wait = waitGate.check(input, G, host, gates); } catch {}
  if (wait && wait.deny) emit('deny', wait.deny);
  if (wait) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput: wait.updatedInput, additionalContext: wait.note } }));
    process.exit(0);
  }

  // 2) 自动放行(只读/导航;拿不准就 defer)
  let allowConf = DEFAULT_ALLOW;
  try {
    if (fs.existsSync(ALLOW)) {
      const c = JSON.parse(fs.readFileSync(ALLOW, 'utf8'));
      if (c && typeof c === 'object') allowConf = Object.assign({}, DEFAULT_ALLOW, c);
    }
  } catch {}

  let ok = false;
  if ((allowConf.tools || []).includes(tool)) ok = true;
  else if (tool === 'Bash') ok = isSafeBash(ti.command, allowConf);
  else if (/^mcp__/.test(tool)) ok = isSafeMcp(tool, allowConf);
  if (ok) emit('allow', '翼德放行(只读/安全操作,免审批)');

  process.exit(0);
} catch (e) { process.exit(0); }
