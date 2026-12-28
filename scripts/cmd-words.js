'use strict';
// 翼德 · 命令行拆词:把一条 Bash / PowerShell 命令拆成一段段简单命令,剥掉前缀赋值、启动器(env/sudo/time/npx…)
// 和 sh -c / bash -lc / cmd /c / powershell -Command 外壳,得到每段真正执行的命令词。
// 给 pre-tool-use.js(不可撤销操作规则、自动放行的密钥文件判断)和 stop-audit.js(诚实度闸"真跑过验证")共用。
// 只是近似 shell 语法:引号、转义、分隔符、注释够用就行;认不出的写法只会漏判,不会抛错。
// 规则只看得见命令文本:脚本里的命令、别的拼法照样能绕过去,这里降低风险,不是消除风险。
// 仅用 Node 内置模块。

// 一个参数是不是密钥文件(路径里的 \ 先换成 /,不分大小写)。
//   .env / .env.*(.env.example / .sample / .template 除外)、~/.ssh ~/.aws ~/.gnupg ~/.config/gh 下的任何文件、
//   id_rsa / id_ed25519 这类私钥(.pub 公钥除外)、*.pem / *.key、credentials、.git-credentials、.netrc/_netrc、.npmrc、.pypirc、
//   Windows 上 gh 的登录文件(%APPDATA%/GitHub CLI/hosts.yml)。前面可以带任意目录或 HEAD: / --file= 这类前缀。
const SECRET_FILE_SRC = '(?:[^ ]*[/:=])?(?:' + [
  '\\.env(?:\\.(?!(?:example|sample|template)(?: |$))[^ /]+)?',
  'id_(?:rsa|dsa|ecdsa|ed25519)(?![^ /]*\\.pub(?: |$))[^ /]*',
  '[^ /]+\\.(?:pem|key)',
  'credentials',
  '\\.git-credentials',
  '[._]netrc',
  '\\.npmrc',
  '\\.pypirc',
  '\\.(?:ssh|aws|gnupg)(?:/[^ ]*)?',
  '\\.config/gh(?:/[^ ]*)?',
  'github cli/hosts\\.yml',
].join('|') + ')(?= |$)';
const SECRET_TOKEN_RE = new RegExp('^' + SECRET_FILE_SRC, 'i');

function norm(t) { return String(t).replace(/\\/g, '/'); }
function isSecretPath(tok) { try { return SECRET_TOKEN_RE.test(norm(tok)); } catch { return false; } }

// 拆词:返回段数组,每段是 [{ t: 词, q: 这个词有没有引号部分 }]。
// 分段:&& || ; | & 换行 ( ) $( 反引号;# 开头的词到行尾是注释;> < 单独成词(2>&1 整体算一个词)。
// 引号:'…' 原样;"…" 里只认 \" 和 \\ 转义。引号外的 \ 只在后面跟空白/引号/换行时算转义(Windows 路径照常)。
function split(text) {
  const segs = [];
  let seg = [], cur = '', has = false, q = false, subs = [];
  const endTok = () => { if (has) seg.push(subs.length ? { t: cur, q, subs } : { t: cur, q }); cur = ''; has = false; q = false; subs = []; };
  const endSeg = () => { endTok(); if (seg.length) segs.push(seg); seg = []; };
  const s = typeof text === 'string' ? text : '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") {
      const j = s.indexOf("'", i + 1);
      const end = j < 0 ? s.length : j;
      cur += s.slice(i + 1, end); has = true; q = true; i = end;
      continue;
    }
    if (c === '"') {
      let j = i + 1, part = '';
      for (; j < s.length && s[j] !== '"'; j++) {
        if (s[j] === '\\' && (s[j + 1] === '"' || s[j + 1] === '\\')) { part += s[j + 1]; j++; } else part += s[j];
      }
      // 双引号里的 $(…) / 反引号照样会执行,记下来交给 commands() 再拆一遍
      for (const m of part.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)) subs.push(m[1] !== undefined ? m[1] : m[2]);
      cur += part; has = true; q = true; i = j;
      continue;
    }
    if (c === '\\' && i + 1 < s.length && /[\s'"]/.test(s[i + 1])) {
      if (s[i + 1] !== '\n' && s[i + 1] !== '\r') { cur += s[i + 1]; has = true; }
      i++;
      continue;
    }
    if (c === '#' && !has) { while (i < s.length && s[i] !== '\n') i++; endSeg(); continue; }
    if (c === '\n' || c === '\r' || c === ';' || c === '(' || c === ')' || c === '`') { endSeg(); continue; }
    if (c === '$' && s[i + 1] === '(') { endSeg(); i++; continue; }
    if (c === '&' || c === '|') { endSeg(); if (s[i + 1] === c) i++; continue; }
    if (c === '>' || c === '<') {
      endTok();
      let r = c;
      while (s[i + 1] === '>' || s[i + 1] === '<') { r += s[i + 1]; i++; }
      if (s[i + 1] === '&') { r += '&'; i++; while (/[0-9-]/.test(s[i + 1] || '')) { r += s[i + 1]; i++; } }
      seg.push({ t: r, q: false });
      continue;
    }
    if (/\s/.test(c)) { endTok(); continue; }
    cur += c; has = true;
  }
  endSeg();
  return segs;
}

// 命令词归一:取文件名、小写、去掉 .exe/.cmd/.bat/.ps1 以外的扩展名不动(deploy.sh 保留)。
function verbName(t) {
  const b = norm(t).split('/').pop().toLowerCase();
  return b.replace(/\.(exe|cmd|bat)$/, '');
}

const ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*=/;
// 启动器:后面跟的才是真正执行的命令。值 = 带一个参数的选项。
const LAUNCHERS = {
  env: ['-u', '--unset', '-C', '--chdir'],
  sudo: ['-u', '-g', '-h', '-p', '-C', '-D', '-r', '-t', '-U', '-T'],
  time: ['-f', '--format', '-o', '--output'],
  nice: ['-n', '--adjustment'],
  nohup: [],
  command: [],
  exec: ['-a'],
  xargs: ['-I', '-n', '-P', '-L', '-l', '-d', '-E', '-e', '-s', '-a', '--arg-file', '--delimiter', '--max-args', '--max-procs', '--max-lines', '--replace'],
  timeout: ['-s', '--signal', '-k', '--kill-after'],
  npx: ['-p', '--package'],
};
// 不透明的启动器:里面的命令看不全(xargs 从标准输入补参数、sudo 换身份、env -S / npx -c 自己再拆一遍字符串)。
const OPAQUE = new Set(['xargs', 'sudo']);

// 从 words[i] 起跳过前缀赋值和启动器,返回 { i: 真正命令词的下标, opaque, launchers: [经过的启动器], script: env -S 的字符串 }。
// i === words.length 表示后面没命令了(比如单独一个 env)。
function skipLaunchers(words, start) {
  const w = words.map(x => (typeof x === 'string' ? x : x.t));
  let i = start || 0, opaque = false, script = null;
  const seen = [];
  for (;;) {
    while (i < w.length && ASSIGN_RE.test(w[i])) i++;
    if (i >= w.length) break;
    const v = verbName(w[i]);
    if (!Object.prototype.hasOwnProperty.call(LAUNCHERS, v)) break;
    if (v === 'command' && /^-[vV]$/.test(w[i + 1] || '')) break; // command -v 是查命令,不是执行
    seen.push(v);
    if (OPAQUE.has(v)) opaque = true;
    const withArg = LAUNCHERS[v];
    i++;
    while (i < w.length && /^-/.test(w[i])) {
      const o = w[i];
      if (o === '--') { i++; break; }
      if ((v === 'env' && /^(-S|--split-string)/.test(o)) || (v === 'npx' && /^(-c|--call)$/.test(o))) {
        opaque = true;
        const eq = o.indexOf('=');
        script = eq > 0 ? o.slice(eq + 1) : (o.length > 2 && o[1] !== '-' ? o.slice(2) : (w[i + 1] || ''));
        i = w.length;
        break;
      }
      if (withArg.includes(o)) { i += 2; continue; }
      i++;
    }
    if (v === 'timeout' && i < w.length && /^\d/.test(w[i])) i++; // timeout 10 cmd
    if (v === 'nice' && i < w.length && /^-\d+$/.test(w[i])) i++;
  }
  return { i: Math.min(i, w.length), opaque, launchers: seen, script };
}

// 外壳:sh -c "…" / bash -lc "…" / cmd /c … / powershell -Command …。返回里面的命令文本,不是外壳就返回 null。
function shellScript(verb, args) {
  const a = args.map(x => x.t);
  if (/^(sh|bash|zsh|dash|ksh)$/.test(verb)) {
    for (let k = 0; k < a.length; k++) {
      if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(a[k])) return k + 1 < a.length ? a[k + 1] : '';
      if (!/^-/.test(a[k])) return null; // bash script.sh:跑的是脚本文件,看不见内容
    }
    return null;
  }
  if (verb === 'cmd') {
    const k = a.findIndex(x => /^\/[ck]$/i.test(x));
    return k >= 0 ? a.slice(k + 1).join(' ') : null;
  }
  if (verb === 'powershell' || verb === 'pwsh') {
    const k = a.findIndex(x => /^-(c|command)$/i.test(x));
    return k >= 0 ? a.slice(k + 1).join(' ') : null;
  }
  return null;
}

// 主入口:一条命令文本 → 每段真正执行的命令 [{ verb, args: [{t,q}], opaque, launchers }]。外壳本身不列,列它里面的命令。
const SKIP_WORDS = new Set(['!', '{', '}', 'if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until']);
function commands(text, depth) {
  const out = [];
  if ((depth || 0) > 3) return out;
  let segs;
  try { segs = split(text); } catch { return out; }
  for (const seg of segs) {
    let s0 = 0;
    while (s0 < seg.length && !seg[s0].q && SKIP_WORDS.has(seg[s0].t)) s0++;
    const r = skipLaunchers(seg, s0);
    if (r.script !== null) { out.push(...commands(r.script, (depth || 0) + 1)); continue; }
    if (r.i >= seg.length) continue;
    for (const x of seg) if (x.subs) for (const sc of x.subs) out.push(...commands(sc, (depth || 0) + 1));
    const verb = verbName(seg[r.i].t);
    const args = seg.slice(r.i + 1);
    const inner = shellScript(verb, args);
    if (inner !== null) { out.push(...commands(inner, (depth || 0) + 1)); continue; }
    out.push({ verb, verbQuoted: seg[r.i].q, args, opaque: r.opaque, launchers: r.launchers });
  }
  return out;
}

// git 的全局选项(子命令之前的 -C <目录> / -c <键=值> / --git-dir=… 等)去掉,让规则直接对 "git push …" 匹配。
const GIT_GLOBAL_WITH_ARG = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env']);
// 给规则匹配用的一行:命令词 + 参数,词之间一个空格,路径里的 \ 换成 /。dropQuoted:引号里的参数不要(诚实度闸用)。
function canonical(cmd, dropQuoted) {
  let args = cmd.args;
  if (cmd.verb === 'git') {
    let k = 0;
    while (k < args.length && /^-/.test(args[k].t)) k += (GIT_GLOBAL_WITH_ARG.has(args[k].t) ? 2 : 1);
    args = args.slice(k);
  }
  const parts = [cmd.verb];
  for (const a of args) if (!(dropQuoted && a.q)) parts.push(norm(a.t));
  return parts.join(' ');
}

module.exports = { split, commands, canonical, shellScript, skipLaunchers, verbName, isSecretPath, SECRET_FILE_SRC, LAUNCHERS, OPAQUE };
