#!/usr/bin/env node
'use strict';
// 翼德 · 自检套件(纯 Node,无依赖)。跑:`node test/run.js` 或 `npm test`。
// 覆盖逻辑最重、最容易回归的几块:glob 匹配、索引自愈、PreToolUse allow/deny/defer、会话健康度、charter 注入。
// 教训(§10):以前全靠手动 node 试,bug 漏到很晚。改完先跑这个。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SCRIPTS = path.join(ROOT, 'scripts');

// 临时大脑(隔离,不碰真实 ~/.yide)
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'yide-test-'));
const BRAIN = path.join(TMP, '.yide');
fs.mkdirSync(path.join(BRAIN, '.meta'), { recursive: true });
fs.mkdirSync(path.join(BRAIN, 'core'), { recursive: true });
process.env.YIDE_HOME = BRAIN; // 给本进程内 require 的模块用
process.env.YIDE_LOCAL = path.join(TMP, '.yide-local'); // 本机私有状态隔离到临时目录(别碰真实 ~/.yide-local)
// 用户主目录也隔离:session-start 会把临时大脑的 experts 同步进 ~/.claude/agents,不隔离就把模板写进真实 agents(10-31 出过)
const FAKE_HOME = path.join(TMP, 'home');
fs.mkdirSync(FAKE_HOME, { recursive: true });
process.env.HOME = FAKE_HOME; process.env.USERPROFILE = FAKE_HOME;

let pass = 0, fail = 0;
const fails = [];
function t(name, fn) {
  try { fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; fails.push(name); console.log('  ✗ ' + name + '  → ' + (e && e.message)); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assert failed'); }

// 用 PreToolUse hook 跑一条输入,返回 'allow'|'deny'|'defer'
function preToolDecision(input, env) {
  const out = execFileSync('node', [path.join(SCRIPTS, 'pre-tool-use.js')], {
    input: JSON.stringify(input),
    env: Object.assign({}, process.env, env || {}),
    encoding: 'utf8',
  }).trim();
  if (!out) return 'defer';
  try { return JSON.parse(out).hookSpecificOutput.permissionDecision; } catch { return 'defer'; }
}

console.log('翼德自检:');

// === 1. globToRe(把关器 suppressed 规则的路径匹配;原属教训 scope,2026-07-25 迁入 lib)===
const { globToRe } = require(path.join(SCRIPTS, 'lib.js'));
t('glob **/*.cs 命中嵌套与根', () => {
  const re = globToRe('**/*.cs');
  assert(re.test('Assets/A/B.cs'), '应命中嵌套');
  assert(re.test('Foo.cs'), '应命中根');
  assert(!re.test('Foo.js'), '不应命中 .js');
});
t('glob Assets/** 命中目录下任意', () => {
  const re = globToRe('Assets/**');
  assert(re.test('Assets/Scripts/Player.cs'), '应命中');
  assert(!re.test('Packages/x.cs'), '不应命中别的目录');
});
t('glob ? 单字符', () => {
  const re = globToRe('Foo?.cs');
  assert(re.test('FooX.cs') && !re.test('Foo.cs'), '? 应恰好一个字符');
});

// === 2. index-util 自愈 ===
const { makeIndex } = require(path.join(SCRIPTS, 'index-util.js'));
t('index-util 构建 + 源变更后自愈重建', () => {
  const dir = path.join(TMP, 'idx');
  fs.mkdirSync(dir, { recursive: true });
  const ip = path.join(dir, 'index.json');
  fs.writeFileSync(path.join(dir, 'a.md'), 'A');
  const idx = makeIndex({
    sourceDir: () => dir, indexPath: () => ip,
    fileFilter: n => /\.md$/.test(n), parse: (f) => ({ name: path.basename(f) }), key: 'items',
  });
  assert(idx.getIndex().length === 1, '初次应 1 条');
  // 把索引 mtime 调到过去,再加一个源文件 → 应重建
  const past = new Date(Date.now() - 60000);
  fs.utimesSync(ip, past, past);
  fs.writeFileSync(path.join(dir, 'b.md'), 'B');
  assert(idx.getIndex().length === 2, '源变更后应自愈到 2 条');
});

// === 3. PreToolUse allow / defer / deny ===
t('allow:只读 bash(git status)', () => assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git status' } }) === 'allow'));
t('allow:只读 MCP(read_console)', () => assert(preToolDecision({ tool_name: 'mcp__unity__read_console', tool_input: {} }) === 'allow'));
t('defer:危险 bash(rm -rf)', () => assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'rm -rf /tmp/x' } }) === 'defer'));
t('defer:写重定向', () => assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'echo hi > f.txt' } }) === 'defer'));
t('defer:Write 工具仍审批', () => assert(preToolDecision({ tool_name: 'Write', tool_input: { file_path: '/a', content: 'x' } }) === 'defer'));
t('defer:mutate MCP(manage_scene)', () => assert(preToolDecision({ tool_name: 'mcp__unity__manage_scene', tool_input: {} }) === 'defer'));
t('deny:命中 hook-rules 且优先于 allow', () => {
  const dbrain = path.join(TMP, 'denybrain', '.yide');
  fs.mkdirSync(path.join(dbrain, '.meta'), { recursive: true });
  fs.writeFileSync(path.join(dbrain, '.meta', 'hook-rules.json'), JSON.stringify({ rules: [{ pattern: 'SECRET_KEY', reason: '密钥', tools: ['*'] }] }));
  const d = preToolDecision({ tool_name: 'Bash', tool_input: { command: 'cat SECRET_KEY.txt' } }, { YIDE_HOME: dbrain });
  assert(d === 'deny', '应 deny(即便 cat 在 allow 白名单)');
});

// === 4. session-health 重开提醒(阈值 + 只发一次)===
const { sessionNudge } = require(path.join(SCRIPTS, 'session-health.js'));
t('session-health:纠正满 3 次才提醒,且只一次', () => {
  const sid = 'test-sess';
  assert(!sessionNudge({ prompt: '不对', session_id: sid }), '第1次不该提醒');
  assert(!sessionNudge({ prompt: '又错了', session_id: sid }), '第2次不该提醒');
  assert(/新会话/.test(sessionNudge({ prompt: '怎么又改坏了', session_id: sid }) || ''), '第3次应提醒重开');
  assert(!sessionNudge({ prompt: '还是不行啊', session_id: sid }), '第4次不该重复提醒');
});

// === 5. charter 注入(SessionStart)===
t('SessionStart 注入 charter + 红线', () => {
  // 用模板大脑跑一次
  const sb = path.join(TMP, 'startbrain', '.yide');
  fs.mkdirSync(path.join(sb, 'core'), { recursive: true });
  for (const f of ['identity.md', 'hard-rules.md', 'charter.md']) {
    fs.copyFileSync(path.join(ROOT, 'templates', 'brain', 'core', f), path.join(sb, 'core', f));
  }
  fs.writeFileSync(path.join(sb, 'INDEX.md'), '# index'); // 健康大脑要过完整性哨兵
  const out = execFileSync('node', [path.join(SCRIPTS, 'session-start.js')], {
    input: '{}', encoding: 'utf8',
    env: Object.assign({}, process.env, { YIDE_HOME: sb, CLAUDE_PLUGIN_ROOT: ROOT, CLAUDE_PROJECT_DIR: TMP }),
  });
  const ctx = JSON.parse(out).hookSpecificOutput.additionalContext || '';
  assert(ctx.includes('工作准则'), '应含 charter');
  assert(ctx.includes('红线') || ctx.includes('hard-rules'), '应含红线');
});

// === 6. 版本落后提醒(Fix6)===
function startCtx(brainVerOrNull) {
  const vb = path.join(TMP, 'verbrain-' + (brainVerOrNull || 'none'), '.yide');
  fs.mkdirSync(path.join(vb, 'core'), { recursive: true });
  fs.mkdirSync(path.join(vb, '.meta'), { recursive: true });
  for (const f of ['identity.md', 'hard-rules.md', 'charter.md']) fs.copyFileSync(path.join(ROOT, 'templates', 'brain', 'core', f), path.join(vb, 'core', f));
  fs.writeFileSync(path.join(vb, 'INDEX.md'), '# index'); // 健康大脑要过完整性哨兵
  if (brainVerOrNull) fs.writeFileSync(path.join(vb, '.meta', 'plugin-version.txt'), brainVerOrNull);
  const out = execFileSync('node', [path.join(SCRIPTS, 'session-start.js')], {
    input: '{}', encoding: 'utf8',
    env: Object.assign({}, process.env, { YIDE_HOME: vb, CLAUDE_PLUGIN_ROOT: ROOT, CLAUDE_PROJECT_DIR: TMP }),
  });
  return JSON.parse(out).hookSpecificOutput.additionalContext || '';
}
t('版本落后→一行"已更新"提示;不落后/无文件→不提示', () => {
  assert(/已更新到 v/.test(startCtx('0.1.0')), '落后应提示已自动更新');
  assert(!/已更新到 v/.test(startCtx('99.0.0')), '领先不该提示');
  assert(!/已更新到 v/.test(startCtx(null)), '无版本文件(新用户)不该提示');
});

// === 7. mockup / 角色镜头 / 战绩判据(本轮新增)===
t('mockup 动作 + 批注层文件齐全', () => {
  assert(fs.existsSync(path.join(ROOT, 'actions', 'mockup.md')), '缺 actions/mockup.md');
  const an = fs.readFileSync(path.join(ROOT, 'templates', 'mockup', 'annotate.html'), 'utf8');
  assert(/复制反馈给翼德/.test(an) && /yd-region/.test(an) && /openPop/.test(an), '批注层应含复制按钮 + 点选组件逻辑');
  assert(!/#yd-ov/.test(an), '批注层不应再有拖拽 overlay');
});
t('4 个角色镜头存在且 frontmatter name 正确', () => {
  for (const n of ['architect', 'ui-ux', 'art-director', 'pm']) {
    const f = path.join(ROOT, 'templates', 'brain', 'experts', n + '.md');
    assert(fs.existsSync(f), '缺镜头 ' + n);
    assert(new RegExp('name:\\s*' + n + '\\b').test(fs.readFileSync(f, 'utf8')), n + ' frontmatter name 不对');
  }
});
t('SKILL 路由含 mockup', () => {
  assert(/actions\/mockup\.md/.test(fs.readFileSync(path.join(ROOT, 'SKILL.md'), 'utf8')), 'SKILL 缺 mockup 路由');
});
t('战绩判据不再进开场注入(2026-10-30 去杂事)', () => {
  const eb = path.join(TMP, 'eggbrain', '.yide');
  fs.mkdirSync(path.join(eb, '.meta'), { recursive: true });
  const { extractionContext } = require(path.join(SCRIPTS, 'extraction-context.js'));
  const out = extractionContext(eb, '/some/extraction-raiders', ROOT) || '';
  assert(!/战绩判据/.test(out) && !/progress\.js/.test(out), '开场注入不应再要求模型记战绩');
});

t('项目档案有 UI/UX 预设;mockup 读预设 + 存确认稿文件夹', () => {
  const tpl = fs.readFileSync(path.join(ROOT, 'templates', 'brain', 'projects', '_TEMPLATE.md'), 'utf8');
  assert(/UI\/UX 设计预设/.test(tpl) && /确认线稿文件夹/.test(tpl), '项目模板缺 UI/UX 预设 / 确认稿文件夹');
  const mk = fs.readFileSync(path.join(ROOT, 'actions', 'mockup.md'), 'utf8');
  assert(/UI\/UX 设计预设/.test(mk) && /确认线稿文件夹/.test(mk), 'mockup 应先读预设并存确认稿');
});
t('批注层自动保存(无保存按钮、input 即存)', () => {
  const an = fs.readFileSync(path.join(ROOT, 'templates', 'mockup', 'annotate.html'), 'utf8');
  assert(/addEventListener\('input'/.test(an) && /已自动保存/.test(an), '批注层应边打边自动保存');
  assert(!/id="yd-save"/.test(an), '不应再有"保存"按钮(yd-saved 指示器不算)');
});

t('闭环造鸭:plan 四阶段 + 路由', () => {
  const p = fs.readFileSync(path.join(ROOT, 'actions', 'plan.md'), 'utf8');
  assert(/闭环造鸭/.test(p), 'plan 应叫闭环造鸭');
  for (const ph of ['对齐', '造', '验', '交付']) assert(p.includes('· ' + ph) || p.includes('阶段'), '缺阶段 ' + ph);
  assert(/test run|run_tests/.test(p) && /自动验到全绿/.test(p), '应有 oracle 验证到全绿');
  const skill = fs.readFileSync(path.join(ROOT, 'SKILL.md'), 'utf8');
  assert(/actions\/plan\.md/.test(skill) && /闭环造鸭/.test(skill), 'SKILL 缺 plan 路由/闭环造鸭触发词');
});
t('闭环造鸭:producer 改进 8 条都在', () => {
  const p = fs.readFileSync(path.join(ROOT, 'actions', 'plan.md'), 'utf8');
  assert(/验收分层|逻辑·自动测/.test(p) && /手感·试玩/.test(p), '缺验收分三层(治假绿)');
  assert(/接口盘点/.test(p), '缺接口盘点(治集成屎山)');
  assert(/竖切|垂直切片/.test(p), '缺垂直切片优先(治失控/早反馈)');
  assert(/隔离|additive/.test(p), '缺隔离开发');
  assert(/掉线/.test(p) && /(上限|卡住)/.test(p), '缺循环护栏(掉线降级/上限/卡住)');
  assert(/可调参数|config/.test(p), '缺可调参数集中(治试玩回流)');
  assert(/试玩清单/.test(p), '缺试玩清单(治不信绿)');
  assert(/\[假设\]|智能默认/.test(p), '缺智能默认(治几句话太模糊)');
  assert(/借皮/.test(p), '缺 prefab 只借皮');
});

t('闭环造鸭:开造前检查点 + 失败回滚(归 plan,不另起动作)', () => {
  const p = fs.readFileSync(path.join(ROOT, 'actions', 'plan.md'), 'utf8');
  assert(/检查点/.test(p) && /原子 commit/.test(p) && /不 `git stash`、不建\/切分支/.test(p), '缺"开造前记检查点(里程碑原子 commit,不 stash 不建分支)"');
  assert(/git revert/.test(p), '回滚应走 git revert(不改写历史、不碰别人的活)');
  assert(/回滚/.test(p) && /一个单位/.test(p) && /\.checkpoint/.test(p), '缺失败回滚(整段一次撤 + 读 checkpoint)');
  assert(/回滚/.test(fs.readFileSync(path.join(ROOT, 'SKILL.md'), 'utf8')), 'SKILL plan 路由应含回滚触发词');
});

t('测试分工:玩法以 PlayMode 为真值(plan + unity.md)', () => {
  const p = fs.readFileSync(path.join(ROOT, 'actions', 'plan.md'), 'utf8');
  assert(/PlayMode 为真值|玩法以 PlayMode/.test(p) && !/EditMode 优先/.test(p), 'plan 应改成按层分工、玩法以 PlayMode 为真值');
  const u = fs.readFileSync(path.join(ROOT, 'templates', 'brain', 'style', 'unity.md'), 'utf8');
  assert(/EditMode/.test(u) && /PlayMode/.test(u) && /真值/.test(u), 'unity.md 应有 EditMode/PlayMode 分工知识');
});

t('resolve:发货默认+用户层 读取时合并(去重不拆 + 自定义 + 禁用)', () => {
  const { resolve } = require(path.join(SCRIPTS, 'resolve.js'));
  const rb = path.join(TMP, 'resolvebrain', '.yide');
  fs.mkdirSync(path.join(rb, 'core'), { recursive: true });
  fs.mkdirSync(path.join(rb, '.meta'), { recursive: true });
  // 模拟"旧大脑":用户层 = 发货 6 条默认(原样) + 1 条自定义
  const shipped = fs.readFileSync(path.join(ROOT, 'templates', 'brain', 'core', 'hard-rules.md'), 'utf8');
  fs.writeFileSync(path.join(rb, 'core', 'hard-rules.md'), shipped + '\n7. **[sev:7]** IMPORTANT — 测试自定义规则。(防测试)\n');

  let out = resolve('hard-rules', ROOT, rb);
  assert(/防测试/.test(out), '应保留用户自定义红线');
  assert((out.match(/防"编造事实\/API"/g) || []).length === 1, '默认红线不该因"旧大脑也有"而重复(去重不拆)');

  // 禁用某条默认
  fs.writeFileSync(path.join(rb, '.meta', 'redline-suppress.json'), JSON.stringify(['防"编造事实/API"']));
  out = resolve('hard-rules', ROOT, rb);
  assert(!/防"编造事实\/API"/.test(out), '被 suppress 的默认应消失');
  assert(/防测试/.test(out), 'suppress 不影响自定义');

  // charter 读发货
  assert(/工作准则/.test(resolve('charter', ROOT, rb)), 'charter 应能从插件读到');
});

t('resolve:红线认编号列表项,不再要求 IMPORTANT;带 IMPORTANT 的旧行照收且 key 不变', () => {
  const { resolve } = require(path.join(SCRIPTS, 'resolve.js'));
  const rb = path.join(TMP, 'resolvebrain-plain', '.yide');
  fs.mkdirSync(path.join(rb, 'core'), { recursive: true });
  fs.mkdirSync(path.join(rb, '.meta'), { recursive: true });
  fs.writeFileSync(path.join(rb, 'core', 'hard-rules.md'), [
    '# 绝对红线',
    '> 说明行不是红线。',
    '1. **[sev:5]** 不带标记的规则,因为理由写清了就够。(防无标记)',
    '2. **[sev:8]** IMPORTANT — 旧写法改写默认。(防"编造事实/API")',
    '- 不是编号项,不收。(防非编号)',
    '普通段落也不收。(防段落)',
  ].join('\n'));
  let out = resolve('hard-rules', ROOT, rb);
  assert(/防无标记/.test(out), '不带 IMPORTANT 的编号项应收进红线');
  assert(/旧写法改写默认/.test(out) && (out.match(/防"编造事实\/API"/g) || []).length === 1, '带 IMPORTANT 的旧行应照收,且仍按同 tag 改写默认');
  assert(!/防非编号/.test(out) && !/防段落/.test(out) && !/说明行/.test(out), '非编号行不该收进红线');
  // key 不变:按旧 key 禁用仍生效
  fs.writeFileSync(path.join(rb, '.meta', 'redline-suppress.json'), JSON.stringify(['防"编造事实/API"', '防无标记']));
  out = resolve('hard-rules', ROOT, rb);
  assert(!/防"编造事实\/API"/.test(out) && !/防无标记/.test(out), 'suppress 按原 key 生效');
  assert(/防"未经同意大改"/.test(out), '另一条发货默认不受影响');
  assert(!/IMPORTANT/.test(resolve('hard-rules', ROOT, path.join(TMP, 'resolvebrain-none'))), '发货默认红线不再带 IMPORTANT');
});

t('adb 只读取证放行;adb shell/install 仍审批', () => {
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'adb logcat -d' } }) === 'allow', 'adb logcat 应放行');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'adb devices' } }) === 'allow', 'adb devices 应放行');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'adb pull /sdcard/x .' } }) === 'allow', 'adb pull 应放行');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'adb shell rm -rf /sdcard' } }) === 'defer', 'adb shell 应回落审批');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'adb install app.apk' } }) === 'defer', 'adb install 应回落审批');
});
t('安卓真机 QA:全绿才惊动勾哥、真机可选、adb+SOP', () => {
  const q = fs.readFileSync(path.join(ROOT, 'actions', 'qa.md'), 'utf8');
  assert(/安卓真机/.test(q) && /adb pull/.test(q) && /EvidenceCapture/.test(q), 'qa 缺安卓真机取证流程');
  assert(/全绿/.test(q) && /可选/.test(q), 'qa 缺"全绿才惊动勾哥、真机可选"');
  const p = fs.readFileSync(path.join(ROOT, 'actions', 'plan.md'), 'utf8');
  assert(/真机实测.*可选|可选.*真机/.test(p) && /全绿.*惊动勾哥/.test(p), 'plan 阶段四缺"全绿才惊动、真机可选"');
  assert(fs.existsSync(path.join(ROOT, 'integrations', 'android', 'SETUP.md')), '缺 integrations/android/SETUP.md');
});

t('手感反馈表(交互)+ 联合优化回流', () => {
  const ff = fs.readFileSync(path.join(ROOT, 'templates', 'qa', 'feel-form.html'), 'utf8');
  assert(/yd-feel/.test(ff) && /提交反馈给翼德/.test(ff) && /还行/.test(ff) && /要改/.test(ff), 'feel-form 缺交互选项/提交按钮');
  const q = fs.readFileSync(path.join(ROOT, 'actions', 'qa.md'), 'utf8');
  assert(/feel-form/.test(q) && /art-director/.test(q) && /ui-ux/.test(q) && /定夺/.test(q), 'qa 缺"交互手感表 + 联合优化(数值/设计+PM)供勾哥定夺"');
});

t('项目文档管理:docs + 自动加载用 CLAUDE.md(非 AGENTS.md)+ SETUP + 模板', () => {
  const d = fs.readFileSync(path.join(ROOT, 'actions', 'docs.md'), 'utf8');
  assert(/CLAUDE\.md/.test(d) && /\.cache\/confluence/.test(d) && /导出/.test(d), 'docs 缺三层(源/镜像/CLAUDE.md)');
  assert(/不是 `AGENTS\.md`|不读 `AGENTS\.md`|不是 AGENTS\.md/.test(d) || /自动加载的是.*CLAUDE\.md/.test(d), 'docs 应写明自动加载的是 CLAUDE.md 不是 AGENTS.md');
  assert(/7\s*天|懒同步/.test(d) && /增量/.test(d), 'docs 缺 7 天懒同步/增量');
  const skill = fs.readFileSync(path.join(ROOT, 'SKILL.md'), 'utf8');
  assert(/actions\/docs\.md/.test(skill) && /项目文档/.test(skill), 'SKILL 缺 docs 路由');
  assert(fs.existsSync(path.join(ROOT, 'integrations', 'confluence', 'SETUP.md')), '缺 confluence SETUP');
  assert(/CLAUDE\.md/.test(fs.readFileSync(path.join(ROOT, 'actions', 'plan.md'), 'utf8')), 'plan 读 context 应含 CLAUDE.md');
  assert(/项目文档/.test(fs.readFileSync(path.join(ROOT, 'templates', 'brain', 'projects', '_TEMPLATE.md'), 'utf8')), '项目模板缺 项目文档 段');
});

t('playtest 冻帧标注:action + 路由 + Unity 工具 + 处理脚本 + Google STT + SETUP', () => {
  // action:冻帧标注 / 转写 / 带定位问题清单 / 回流 / 降级 / 铁律
  const a = fs.readFileSync(path.join(ROOT, 'actions', 'playtest.md'), 'utf8');
  assert(/冻帧标注/.test(a) && /转写/.test(a), 'playtest action 缺 冻帧标注 / 转写');
  assert(/命中.*元素|hitPath|带定位/.test(a), 'playtest action 缺 命中元素/带定位(直通代码的卖点)');
  assert(/联合优化回流|art-director/.test(a) && /降级/.test(a), 'playtest action 缺 回流 / 降级');
  assert(/playtest\.js/.test(a) && /F8/.test(a) && /铁律/.test(a), 'playtest action 缺 跑脚本 / F8 / 铁律');
  // SKILL 路由
  const skill = fs.readFileSync(path.join(ROOT, 'SKILL.md'), 'utf8');
  assert(/actions\/playtest\.md/.test(skill) && /playtest/.test(skill), 'SKILL 缺 playtest 路由');
  // Unity 工具(运行时 + 编辑器窗口)+ Google STT 流式转写 + SETUP
  const cs = fs.readFileSync(path.join(ROOT, 'templates', 'qa', 'PlaytestMarker.cs'), 'utf8');
  // 录音已移到编辑器侧 Python 持麦(流式),运行时只管冻帧/截图/命中射线 + 三段状态机
  assert(/Time\.timeScale/.test(cs) && /RaycastAll/.test(cs), 'PlaytestMarker.cs 缺 冻帧/命中射线');
  assert(/UNITY_EDITOR \|\| DEVELOPMENT_BUILD/.test(cs), 'PlaytestMarker.cs 应只在编辑器/Dev包编译,不进正式包');
  assert(/MarkPhase/.test(cs) && /StopRecord/.test(cs), 'PlaytestMarker.cs 缺 三段状态机/停录(停录后转写回填)');
  assert(fs.existsSync(path.join(ROOT, 'templates', 'qa', 'Editor', 'PlaytestMarkerWindow.cs')), '缺 编辑器停靠窗口(不挡游戏)');
  const asr = fs.readFileSync(path.join(ROOT, 'templates', 'qa', 'Editor', 'PlaytestAsrServer.cs'), 'utf8');
  assert(/BeginStream/.test(asr) && /EndStream/.test(asr), 'PlaytestAsrServer.cs 缺 流式转写驱动(BeginStream/EndStream)');
  assert(fs.existsSync(path.join(ROOT, 'integrations', 'playtest-capture', 'stt_google.py')), '缺 Google STT 转写脚本(双模式:Unity stdin 常驻 + playtest.js 批量)');
  const stt = fs.readFileSync(path.join(ROOT, 'integrations', 'playtest-capture', 'stt_google.py'), 'utf8');
  assert(/chirp_3/.test(stt) && /speech_v2/.test(stt) && /__READY__/.test(stt), 'stt_google.py 缺 Chirp3/v2/常驻就绪标记');
  assert(fs.existsSync(path.join(ROOT, 'integrations', 'playtest-capture', 'SETUP.md')), '缺 playtest SETUP');
});
t('playtest 脚本:--help 正常退出并打印用法(冻帧标注模式)', () => {
  const out = execFileSync('node', [path.join(SCRIPTS, 'playtest.js'), '--help'], { encoding: 'utf8' });
  assert(/playtest/.test(out) && /no-asr/.test(out), '--help 应打印用法(含 --no-asr)');
});
t('playtest 跨项目护栏:Unity 写来源项目 + 混项目告警 + 单项目显示来源', () => {
  // Unity 端:context.json 写来源项目 + ProjectId helper(工程文件夹名)
  const cs = fs.readFileSync(path.join(ROOT, 'templates', 'qa', 'PlaytestMarker.cs'), 'utf8');
  assert(/\\"project\\"/.test(cs) && /ProjectId\(\)/.test(cs), 'PlaytestMarker.cs 应把来源项目写进 context.json');
  assert(/Directory\.GetParent\(Application\.dataPath\)/.test(cs), 'ProjectId 应取工程文件夹名(天然每工程唯一)');
  // 处理端:构造 session 跑 playtest.js,验告警/显示
  function runPlaytest(projects) {
    const proj = path.join(TMP, 'ptproj-' + projects.join('_'));
    const sess = path.join(proj, 'QA', 'playtest', 'session-20260101-000000');
    fs.mkdirSync(sess, { recursive: true });
    projects.forEach((p, i) => {
      const md = path.join(sess, 'marker-' + String(i + 1).padStart(2, '0'));
      fs.mkdirSync(md, { recursive: true });
      fs.writeFileSync(path.join(md, 'context.json'), JSON.stringify({ index: i + 1, scene: 'S', project: p, typedNote: 'x' }));
    });
    return execFileSync('node', [path.join(SCRIPTS, 'playtest.js'), '--no-asr'], {
      encoding: 'utf8', env: Object.assign({}, process.env, { CLAUDE_PROJECT_DIR: proj }),
    });
  }
  const mixed = runPlaytest(['ER', 'OtherGame']);
  assert(/文件串项目/.test(mixed) && /ER/.test(mixed) && /OtherGame/.test(mixed), '混入多项目应告警并列出两者');
  assert(/SessionRoot/.test(mixed) && /留空/.test(mixed), '告警应给修复路径(SessionRoot 留空)');
  const single = runPlaytest(['SoloGame']);
  assert(/来源项目:SoloGame/.test(single) && !/文件串项目/.test(single), '单项目应显示来源且不告警');
});

// === 8b. store 本机私有状态 + 原子写(2026-07-02 audit Phase 1)===
t('1.1 writeLocal 落 localDir 而非 .meta;readLocal 本机无值时回退共享(平滑迁移)', () => {
  const sbrain = path.join(TMP, 'storebrain', '.yide');
  const slocal = path.join(TMP, 'storelocal');
  fs.mkdirSync(path.join(sbrain, '.meta'), { recursive: true });
  fs.mkdirSync(slocal, { recursive: true });
  // 用独立 env 加载一份 store(隔离,不污染全局 process.env)
  delete require.cache[require.resolve(path.join(SCRIPTS, 'store.js'))];
  delete require.cache[require.resolve(path.join(SCRIPTS, 'lib.js'))];
  const savedHome = process.env.YIDE_HOME, savedLocal = process.env.YIDE_LOCAL;
  process.env.YIDE_HOME = sbrain; process.env.YIDE_LOCAL = slocal;
  const store = require(path.join(SCRIPTS, 'store.js'));
  // 旧共享副本存在、本机还没有 → readLocal 应回退取到旧值
  fs.writeFileSync(path.join(sbrain, '.meta', 'greet-state.json'), JSON.stringify({ lastGreetDate: '2020-01-01' }));
  assert(store.readLocalJson('greet-state.json', {}).lastGreetDate === '2020-01-01', '本机无值应回退读共享旧副本');
  // 写:落 localDir,不再碰共享
  store.writeLocalJson('greet-state.json', { lastGreetDate: '2026-07-02' });
  assert(fs.existsSync(path.join(slocal, 'greet-state.json')), '应写到 localDir');
  assert(store.readLocalJson('greet-state.json', {}).lastGreetDate === '2026-07-02', '之后应优先读本机值');
  assert(JSON.parse(fs.readFileSync(path.join(sbrain, '.meta', 'greet-state.json'), 'utf8')).lastGreetDate === '2020-01-01', 'writeLocal 不该改共享旧副本(留 migrate 清理)');
  // 恢复
  process.env.YIDE_HOME = savedHome; process.env.YIDE_LOCAL = savedLocal;
  delete require.cache[require.resolve(path.join(SCRIPTS, 'store.js'))];
  delete require.cache[require.resolve(path.join(SCRIPTS, 'lib.js'))];
});
t('1.2 原子写:写后无残留 .tmp;并发覆盖不产生半截文件', () => {
  const abrain = path.join(TMP, 'atomicbrain', '.yide');
  fs.mkdirSync(path.join(abrain, '.meta'), { recursive: true });
  delete require.cache[require.resolve(path.join(SCRIPTS, 'store.js'))];
  delete require.cache[require.resolve(path.join(SCRIPTS, 'lib.js'))];
  const savedHome = process.env.YIDE_HOME;
  process.env.YIDE_HOME = abrain;
  const store = require(path.join(SCRIPTS, 'store.js'));
  store.writeJson('game-state.json', { streak: 3 }, true);
  assert(!fs.existsSync(path.join(abrain, '.meta', 'game-state.json.tmp')), '不该留 .tmp 残留');
  assert(store.readJson('game-state.json', {}).streak === 3, '原子写内容应正确');
  process.env.YIDE_HOME = savedHome;
  delete require.cache[require.resolve(path.join(SCRIPTS, 'store.js'))];
  delete require.cache[require.resolve(path.join(SCRIPTS, 'lib.js'))];
});

// === 8c. 大脑完整性哨兵 + 降级简报(2026-07-02 audit Phase 1.3/1.4)===
function runStart(env) {
  const out = execFileSync('node', [path.join(SCRIPTS, 'session-start.js')], {
    input: '{}', encoding: 'utf8', env: Object.assign({}, process.env, env),
  });
  return JSON.parse(out).hookSpecificOutput;
}
t('1.3 大脑不完整(缺 INDEX.md)→ 报警、不当正常大脑、不 onboard', () => {
  const ib = path.join(TMP, 'incompletebrain', '.yide');
  fs.mkdirSync(path.join(ib, 'core'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'templates', 'brain', 'core', 'identity.md'), path.join(ib, 'core', 'identity.md'));
  const o = runStart({ YIDE_HOME: ib, CLAUDE_PLUGIN_ROOT: ROOT, CLAUDE_PROJECT_DIR: TMP });
  assert(/大脑不完整/.test(o.additionalContext), '应报"大脑不完整"');
  assert(!/工作准则/.test(o.additionalContext), '不该继续输出正常简报');
  assert(!/磨合|初次启动/.test(o.additionalContext), '不该走 onboarding');
});
t('1.3 大脑离线(目录不存在但认领过)→ 报离线、绝不重新 onboard', () => {
  const o = runStart({ YIDE_HOME: path.join(TMP, 'no-such-brain-xyz'), CLAUDE_PLUGIN_ROOT: ROOT, CLAUDE_PROJECT_DIR: TMP });
  assert(/大脑离线/.test(o.additionalContext), '应报"大脑离线"');
  assert(!/磨合|初次启动/.test(o.additionalContext), '认领过就绝不重新 onboarding');
});
t('1.4 顶层 catch 给降级简报而非静默 exit;SessionStart timeout ≥15s', () => {
  const src = fs.readFileSync(path.join(SCRIPTS, 'session-start.js'), 'utf8');
  assert(/降级模式/.test(src) && /catch\s*\(e\)/.test(src), 'catch 分支应 emit 降级简报');
  const h = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
  assert(h.hooks.SessionStart[0].hooks[0].timeout >= 15, 'SessionStart timeout 应 ≥15s');
});
t('1.5 冲突副本巡检:命中英文/中文/数字去重,跳过 archive', () => {
  const { findConflicts, isConflictName } = require(path.join(SCRIPTS, 'conflict-scan.js'));
  assert(isConflictName('identity (conflicted copy 2026-07-02).md'), '英文冲突副本');
  assert(isConflictName('教训的冲突副本.md'), '中文冲突副本');
  assert(isConflictName('note (1).md'), '数字去重副本');
  assert(!isConflictName('normal.md'), '正常文件不命中');
  const cb = path.join(TMP, 'conflictbrain');
  fs.mkdirSync(path.join(cb, 'lessons', 'archive'), { recursive: true });
  fs.writeFileSync(path.join(cb, 'lessons', 'L-x (1).md'), 'x');
  fs.writeFileSync(path.join(cb, 'lessons', 'L-y.md'), 'y');
  fs.writeFileSync(path.join(cb, 'lessons', 'archive', 'old (conflicted copy).md'), 'z');
  const hits = findConflicts(cb).map(p => path.basename(p));
  assert(hits.includes('L-x (1).md'), '应命中活跃区冲突副本');
  assert(!hits.some(h => /old/.test(h)), 'archive 区应跳过');
});

// === 8e. 文档一致性 + skill 引用体检(2026-07-02 audit Phase 3)===
t('3.6 动作数一致:actions/*.md == README 动作表行 == 根 SKILL 路由行;路由文件都存在', () => {
  const actions = fs.readdirSync(path.join(ROOT, 'actions')).filter(n => n.endsWith('.md')).length;
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8').split(/\r?\n/).filter(l => /^\|\s*`[a-z]+`\s*\|/.test(l)).length;
  const skill = fs.readFileSync(path.join(ROOT, 'SKILL.md'), 'utf8');
  const routeFiles = [...skill.matchAll(/\|\s*`[^`]+`.*?actions\/([a-z]+)\.md/g)].map(m => m[1]);
  assert(actions === readme, `README 动作表 ${readme} 行 ≠ actions/*.md ${actions} 个`);
  assert(actions === routeFiles.length, `SKILL 路由 ${routeFiles.length} 行 ≠ actions/*.md ${actions} 个`);
  for (const a of routeFiles) assert(fs.existsSync(path.join(ROOT, 'actions', a + '.md')), `SKILL 路由指向不存在的 actions/${a}.md`);
  assert(!/figma[^-]/i.test(skill.split('---')[2] || ''), '根 SKILL description 不应再宣传 figma 动作(figma 是 skill)');
});
t('3.7 lint-skill-refs:命中悬空引用、跳过占位/无根', () => {
  const { lintRefs, extractRefs } = require(path.join(SCRIPTS, 'lint-skill-refs.js'));
  assert(extractRefs('见 Assets/Foo/Real.cs 和 Assets/Name.unity 和 Assets/x/*.cs').length === 1, '应只抽具体非占位路径(Name/通配跳过)');
  // fixture:一个存在、一个缺失
  const sk = path.join(TMP, 'lintskills');
  const pr = path.join(TMP, 'lintproj');
  fs.mkdirSync(path.join(sk, 's1'), { recursive: true });
  fs.mkdirSync(path.join(pr, 'Assets', 'Real'), { recursive: true });
  fs.writeFileSync(path.join(pr, 'Assets', 'Real', 'Exists.cs'), '//');
  fs.writeFileSync(path.join(sk, 's1', 'SKILL.md'), '引用 Assets/Real/Exists.cs 与 Assets/Gone/Moved.prefab');
  const r = lintRefs(sk, pr);
  assert(!r.skipped && r.checked === 2, '应查 2 条');
  assert(r.missing.length === 1 && /Moved\.prefab/.test(r.missing[0].ref), '应只报缺失的 Moved.prefab');
  assert(lintRefs(sk, path.join(TMP, 'no-unity-here')).skipped === true, '无 Assets/ 的根应 skip');
});

t('3.8 lint-skill-consistency A:抓带日期拍板和原话,跳过 frontmatter/代码块/行内代码/范围', () => {
  const { checkDatedQuotes } = require(path.join(SCRIPTS, 'lint-skill-consistency.js'));
  const r = path.join(TMP, 'lintcons-a');
  fs.mkdirSync(path.join(r, 'skills', 's1', 'references'), { recursive: true });
  fs.writeFileSync(path.join(r, 'skills', 's1', 'SKILL.md'), [
    '---', 'description: 12-11 批过的标杆,2026-12-01 定', '---',
    '- 先回看样板(12-13 勾哥)。',
    '2026-12-15 的结果见下。',
    '通道(勾哥 11-30:「两个都可以」)。',
    '标准也是勾哥原话"太花了"。',
    '勾哥说「可以」「够了」就冻结。',
    '先交 3-5 个单元;mo.co 1-20 那张;比例 16-9;v0.80.36;见 `handoff_2026-10-27/a.html`。',
    '```', '2026-01-02 勾哥:「代码块里不算」', '```',
  ].join('\n'));
  fs.writeFileSync(path.join(r, 'skills', 's1', 'references', 'x.md'), '(12-13 勾哥)references 不在 A 的范围');
  const f = checkDatedQuotes(r).findings;
  const got = f.map(x => `${x.line}:${x.kind}:${x.match}`).sort();
  const want = ['4:date:12-13', '5:date:2026-12-15', '6:date:11-30', '6:quote:勾哥 11-30:「', '7:quote:勾哥原话"'].sort();
  assert(JSON.stringify(got) === JSON.stringify(want), '命中不对:' + got.join(' | '));
});
t('3.9 lint-skill-consistency B:缺失指针报出,存在/跨 skill/占位/仓外/代码块不报', () => {
  const { checkMissingPointers } = require(path.join(SCRIPTS, 'lint-skill-consistency.js'));
  const r = path.join(TMP, 'lintcons-b');
  for (const d of ['skills/s1/references', 'skills/s1/scripts', 'skills/s2/references', 'actions', 'scripts']) fs.mkdirSync(path.join(r, d), { recursive: true });
  fs.writeFileSync(path.join(r, 'skills', 's1', 'references', 'ok.md'), 'x');
  fs.writeFileSync(path.join(r, 'skills', 's1', 'scripts', 'real.js'), '//');
  fs.writeFileSync(path.join(r, 'skills', 's2', 'references', 'cross.md'), 'x');
  fs.writeFileSync(path.join(r, 'scripts', 'lib.js'), '//');
  fs.writeFileSync(path.join(r, 'skills', 's1', 'SKILL.md'), [
    '见 `references/ok.md` 和 `references/gone.md`。',
    '占位 `references/<slug>.md`、`references/0X`;仓外 `~/x/references/a.md`、`Assets/A/B.cs`。',
    '跑 `node "${CLAUDE_SKILL_DIR}/scripts/real.js"`;跨 skill 见 s2 `references/cross.md`;链接 [a](references/gone2.md)。',
    '```', 'python scripts/nothere.py', '```',
  ].join('\n'));
  fs.writeFileSync(path.join(r, 'actions', 'a.md'), '跑 `node "${CLAUDE_SKILL_DIR}/scripts/lib.js"`,转 `actions/nope.md`。');
  const res = checkMissingPointers(r);
  const got = res.findings.map(x => `${x.file}:${x.line}:${x.ref}`).sort();
  const want = ['actions/a.md:1:actions/nope.md', 'skills/s1/SKILL.md:1:references/gone.md', 'skills/s1/SKILL.md:3:references/gone2.md'].sort();
  assert(JSON.stringify(got) === JSON.stringify(want), '缺失不对:' + got.join(' | '));
});
t('3.10 lint-skill-consistency C:同一事实多值才报;事实表每条恰好一个捕获组;--strict 才 exit 1', () => {
  const lc = require(path.join(SCRIPTS, 'lint-skill-consistency.js'));
  for (const f of lc.FACTS) {
    assert(f.id && f.说明 && f.pattern instanceof RegExp, `事实 ${f.id} 缺字段`);
    assert(new RegExp(f.pattern.source + '|').exec('').length === 2, `事实 ${f.id} 的正则应恰好一个捕获组`);
  }
  const r = path.join(TMP, 'lintcons-c');
  fs.mkdirSync(path.join(r, 'skills', 's1', 'references'), { recursive: true });
  fs.mkdirSync(path.join(r, 'actions'), { recursive: true });
  fs.writeFileSync(path.join(r, 'skills', 's1', 'SKILL.md'), '相机 FOV 25,倒角 Bevel 2 段');
  fs.writeFileSync(path.join(r, 'skills', 's1', 'references', '01.md'), '验收用 FOV 30');
  fs.writeFileSync(path.join(r, 'actions', 'x.md'), '同上 Bevel 2 段');
  const res = lc.checkConflictingValues(r);
  assert(res.findings.length === 1 && res.findings[0].id === '游戏镜头FOV', '应只报 FOV 不一致');
  assert(res.findings[0].values.map(v => v.value).sort().join() === '25,30', 'FOV 两个值');
  assert(res.facts.find(f => f.id === 'kitlib倒角段数').values.length === 1, '倒角一致不报');
  const cli = path.join(SCRIPTS, 'lint-skill-consistency.js');
  execFileSync('node', [cli, r], { encoding: 'utf8' }); // 默认只报告,exit 0
  let code = 0;
  try { execFileSync('node', [cli, r, '--strict'], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { code = e.status; }
  assert(code === 1, '--strict 有发现应 exit 1');
});
t('3.11 lint-skill-consistency 真仓:三项都跑得通;B 必须为零,A/C 只报告', () => {
  const { run } = require(path.join(SCRIPTS, 'lint-skill-consistency.js'));
  const r = run(ROOT);
  for (const k of ['A', 'B', 'C']) assert(r[k] && Array.isArray(r[k].findings), `${k} 结果格式不对`);
  assert(r.D && Number.isInteger(r.D.total) && Array.isArray(r.D.files), 'D 结果格式不对');
  for (const f of r.A.findings) assert(f.file && f.line > 0 && (f.kind === 'date' || f.kind === 'quote'), 'A 条目格式不对');
  for (const f of r.C.findings) assert(f.values.length > 1, 'C 发现应有多个值');
  // B 在今天的仓里是零,收紧成门:以后新加的悬空指针直接失败
  assert(r.B.findings.length === 0, 'B 出现悬空指针:' + r.B.findings.map(f => `${f.file}:${f.line} ${f.ref}`).join(', '));
  console.log(`    (只报告,不算失败)一致性:A 带日期拍板/原话 ${r.A.findings.length} · B 悬空指针 ${r.B.findings.length}(门) · C 口径不一致 ${r.C.findings.length} · D 写死项目路径 ${r.D.total}`);
});
t('3.12 lint-skill-consistency D:列出写死的项目文件路径(skills 和 actions),占位不算,--strict 不因 D 失败', () => {
  const lc = require(path.join(SCRIPTS, 'lint-skill-consistency.js'));
  const r = path.join(TMP, 'lintcons-d');
  fs.mkdirSync(path.join(r, 'skills', 's1', 'references'), { recursive: true });
  fs.mkdirSync(path.join(r, 'actions'), { recursive: true });
  fs.writeFileSync(path.join(r, 'skills', 's1', 'SKILL.md'), '改 `Assets/Scripts/A.cs` 和 Assets/Prefabs/B.prefab;占位 Assets/<x>/C.cs、Assets/Name.unity;再提一次 Assets/Scripts/A.cs');
  fs.writeFileSync(path.join(r, 'skills', 's1', 'references', '01.md'), '服务端 CloudCode/src/E.cs');
  fs.writeFileSync(path.join(r, 'actions', 'x.md'), '包 Packages/p/D.asset');
  fs.writeFileSync(path.join(r, 'skills', 's1', 'references', '02.md'), '没有路径');
  const d = lc.listProjectPaths(r);
  assert(d.total === 4, 'D 总数应为 4:' + d.total);
  const got = d.files.map(f => `${f.file}:${f.refs.length}`).join(' | ');
  assert(got === 'skills/s1/SKILL.md:2 | actions/x.md:1 | skills/s1/references/01.md:1', 'D 分文件不对:' + got);
  const out = lc.report(lc.run(r));
  assert(/D 清单 4/.test(out) && /\[D\][^\n]*共 4 条/.test(out), '报告缺 D 汇总');
  execFileSync('node', [path.join(SCRIPTS, 'lint-skill-consistency.js'), r, '--strict'], { encoding: 'utf8', stdio: 'pipe' }); // 只有 D,--strict 也 exit 0
});
t('3.13 audit-injection --real:真实注入超预算打 ⚠,默认 exit 0,--strict exit 1;小大脑不报', () => {
  const mk = (name, extra) => {
    const b = path.join(TMP, name);
    fs.mkdirSync(path.join(b, 'core'), { recursive: true });
    for (const f of ['identity.md', 'hard-rules.md', 'charter.md']) fs.copyFileSync(path.join(ROOT, 'templates', 'brain', 'core', f), path.join(b, 'core', f));
    fs.writeFileSync(path.join(b, 'INDEX.md'), '# index');
    if (extra) fs.writeFileSync(path.join(b, 'core', 'charter-extra.md'), extra);
    return b;
  };
  const cli = path.join(SCRIPTS, 'audit-injection.js');
  const env = b => Object.assign({}, process.env, { YIDE_HOME: b, YIDE_INJECT_BUDGET: '' });
  const big = mk('audit-big', '## 补充\n' + '这是一段很长的用户补充。'.repeat(500));
  const out = execFileSync('node', [cli, '--real'], { encoding: 'utf8', env: env(big) });
  assert(/⚠ 真实注入 \d+ tokens 超出真实大脑预算 2000 tokens[^\n]*最重:补充/.test(out), '大脑超预算应打 ⚠ 和最重节:' + out.slice(-300));
  let code = 0;
  try { execFileSync('node', [cli, '--real', '--strict'], { encoding: 'utf8', stdio: 'pipe', env: env(big) }); } catch (e) { code = e.status; }
  assert(code === 1, '--strict 超预算应 exit 1');
  const small = mk('audit-small', '');
  const out2 = execFileSync('node', [cli, '--real', '--strict'], { encoding: 'utf8', env: env(small) });
  assert(!/⚠/.test(out2) && /真实大脑预算 2000 tokens → ✅/.test(out2), '小大脑不应报 ⚠');
  const out3 = execFileSync('node', [cli, '--real'], { encoding: 'utf8', env: Object.assign(env(big), { YIDE_INJECT_BUDGET: '99999' }) });
  assert(!/⚠/.test(out3), 'YIDE_INJECT_BUDGET 应能调高预算');
});

// === 8g. brain-git 大脑 git 同步(2026-07-02 audit Phase 5)===
t('5.3 brain-git:非 git no-op;git 仓 sync 提交+推、无改动不提交、status clean', () => {
  const bg = require(path.join(SCRIPTS, 'brain-git.js'));
  const plain = path.join(TMP, 'plainbrain');
  fs.mkdirSync(plain, { recursive: true });
  assert(bg.pull(plain).git === false && bg.sync(plain, 'x').git === false && bg.status(plain).git === false, '非 git 大脑一律 no-op');
  const cp = require('child_process');
  const raw = (...a) => cp.execFileSync('git', a, { encoding: 'utf8' });
  const g = (dir, ...a) => cp.execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' });
  const origin = path.join(TMP, 'origin.git');
  const work = path.join(TMP, 'workbrain');
  raw('init', '--bare', '-b', 'main', origin);
  fs.mkdirSync(work, { recursive: true });
  g(work, 'init', '-b', 'main');
  g(work, 'config', 'user.email', 't@t'); g(work, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(work, 'a.md'), '1');
  g(work, 'add', '-A'); g(work, 'commit', '-m', 'init');
  g(work, 'remote', 'add', 'origin', origin);
  g(work, 'push', '-u', 'origin', 'main');
  fs.writeFileSync(path.join(work, 'b.md'), '2');
  const r = bg.sync(work, 'add b');
  assert(r.git && r.committed && r.pushed, 'sync 应提交并推送:' + JSON.stringify(r));
  assert(bg.sync(work, 'noop').committed === false, '无改动不提交');
  const s = bg.status(work);
  assert(s.git && !s.dirty && s.ahead === 0 && s.behind === 0 && s.remoteReachable, 'status 应 clean+可达:' + JSON.stringify(s));
});

// === 8h. 记忆位置(autoMemoryDirectory)===
// 都在子进程里跑,HOME/USERPROFILE 指向临时假主目录,不读真实 ~/.claude。
function memHome(name) {
  const h = path.join(TMP, 'memloc', name, 'home');
  fs.mkdirSync(path.join(h, '.claude'), { recursive: true });
  return h;
}
function memEnv(home, extra) {
  return Object.assign({}, process.env, { HOME: home, USERPROFILE: home, YIDE_CLAUDE_PROJECTS: path.join(home, '.claude', 'projects') }, extra || {});
}
function resolveIn(cwd, home, extra) {
  const code = `process.stdout.write(JSON.stringify(require(${JSON.stringify(path.join(SCRIPTS, 'memory-dir.js'))}).resolveMemory(${JSON.stringify(cwd)})))`;
  return JSON.parse(execFileSync('node', ['-e', code], { encoding: 'utf8', env: memEnv(home, extra) }));
}
function memSettings(dir, name, obj, raw) {
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', name), raw !== undefined ? raw : JSON.stringify(obj));
}
function memIndex(dir, text) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'MEMORY.md'), text || '- [x](x.md) 钩子'); }
t('8h.1 优先级:local > 项目 settings.json > 用户级', () => {
  const home = memHome('prio');
  const proj = path.join(TMP, 'memloc', 'prio', 'proj');
  const sub = path.join(proj, 'src', 'deep');
  fs.mkdirSync(sub, { recursive: true });
  memSettings(home, 'settings.json', { autoMemoryDirectory: path.join(TMP, 'memloc', 'prio', 'user-mem') });
  let r = resolveIn(sub, home);
  assert(r && r.dir === path.join(TMP, 'memloc', 'prio', 'user-mem') && /用户级/.test(r.source), '只有用户级时应用用户级:' + JSON.stringify(r));
  memSettings(proj, 'settings.json', { autoMemoryDirectory: path.join(TMP, 'memloc', 'prio', 'proj-mem') });
  r = resolveIn(sub, home);
  assert(r.dir === path.join(TMP, 'memloc', 'prio', 'proj-mem') && r.source === 'settings.json 的 autoMemoryDirectory' && r.root === proj, '项目级应压过用户级:' + JSON.stringify(r));
  memSettings(proj, 'settings.local.json', { autoMemoryDirectory: path.join(TMP, 'memloc', 'prio', 'local-mem') });
  r = resolveIn(sub, home);
  assert(r.dir === path.join(TMP, 'memloc', 'prio', 'local-mem') && /settings\.local\.json/.test(r.source), 'local 应压过项目级:' + JSON.stringify(r));
});
t('8h.2 ~ 展开 + 相对路径按项目根解析 + BOM 容忍', () => {
  const home = memHome('tilde');
  const proj = path.join(TMP, 'memloc', 'tilde', 'proj');
  fs.mkdirSync(proj, { recursive: true });
  memSettings(proj, 'settings.local.json', null, '\uFEFF' + JSON.stringify({ autoMemoryDirectory: '~/共享盘/项目记忆' }));
  let r = resolveIn(proj, home);
  assert(r && r.dir === path.join(home, '共享盘', '项目记忆'), '~ 应展开成假主目录:' + JSON.stringify(r));
  memSettings(proj, 'settings.local.json', { autoMemoryDirectory: 'notes/mem' });
  r = resolveIn(proj, home);
  assert(r.dir === path.join(proj, 'notes', 'mem'), '相对路径应按项目根解析:' + JSON.stringify(r));
});
t('8h.3 坏 JSON 跳过;都没配回落 slug(YIDE_CLAUDE_PROJECTS)', () => {
  const home = memHome('bad');
  const proj = path.join(TMP, 'memloc', 'bad', 'proj');
  fs.mkdirSync(proj, { recursive: true });
  memSettings(proj, 'settings.local.json', null, '{ 坏掉的 json');
  memSettings(proj, 'settings.json', { autoMemoryDirectory: path.join(TMP, 'memloc', 'bad', 'ok-mem') });
  let r = resolveIn(proj, home);
  assert(r && r.dir === path.join(TMP, 'memloc', 'bad', 'ok-mem'), '坏 local 应跳过,用项目 settings.json:' + JSON.stringify(r));
  const proj2 = path.join(TMP, 'memloc', 'bad', 'proj2');
  fs.mkdirSync(proj2, { recursive: true });
  memSettings(proj2, 'settings.local.json', null, 'not json');
  const slugDir = path.join(home, '.claude', 'projects', proj2.replace(/[^A-Za-z0-9]/g, '-'), 'memory');
  memIndex(slugDir);
  r = resolveIn(proj2, home);
  assert(r && r.dir === slugDir && r.source === '默认位置' && /^\d{4}-\d{2}-\d{2}$/.test(r.mtime), '应回落 slug:' + JSON.stringify(r));
  assert(resolveIn(path.join(TMP, 'memloc', 'bad'), memHome('bad-empty')) === null, '什么都没有应 null');
});
t('8h.4 配了目录但没 MEMORY.md:照报,不换成 slug 目录', () => {
  const home = memHome('empty');
  const proj = path.join(TMP, 'memloc', 'empty', 'proj');
  fs.mkdirSync(proj, { recursive: true });
  memIndex(path.join(home, '.claude', 'projects', proj.replace(/[^A-Za-z0-9]/g, '-'), 'memory'), '- 旧记忆STALE');
  const cfg = path.join(TMP, 'memloc', 'empty', 'not-there');
  memSettings(proj, 'settings.local.json', { autoMemoryDirectory: cfg });
  const r = resolveIn(proj, home);
  assert(r && r.dir === cfg && r.mtime === null, '应返回配置目录且 mtime=null:' + JSON.stringify(r));
  const out = JSON.parse(execFileSync('node', [path.join(SCRIPTS, 'memory-bridge.js')], { input: JSON.stringify({ cwd: proj }), encoding: 'utf8', env: memEnv(home) }));
  const ctx = out.hookSpecificOutput.additionalContext;
  assert(ctx.includes(cfg) && /没有 MEMORY\.md/.test(ctx), '记忆桥应说配置目录没有 MEMORY.md');
  assert(!/旧记忆STALE/.test(ctx), '不该退回 slug 目录的旧索引');
});
t('8h.5 memory-bridge 开头一行:目录 + 来源 + 日期,再接索引', () => {
  const home = memHome('bridge');
  const proj = path.join(TMP, 'memloc', 'bridge', 'proj');
  fs.mkdirSync(proj, { recursive: true });
  const mem = path.join(TMP, 'memloc', 'bridge', 'shared-mem');
  memIndex(mem, '- [甲](a.md) 共享索引MARK');
  memSettings(proj, 'settings.local.json', { autoMemoryDirectory: mem });
  const out = JSON.parse(execFileSync('node', [path.join(SCRIPTS, 'memory-bridge.js')], { input: JSON.stringify({ cwd: proj }), encoding: 'utf8', env: memEnv(home) }));
  const ctx = out.hookSpecificOutput.additionalContext;
  const line = ctx.split('\n').find(l => l.includes('本会话读的记忆目录')) || '';
  assert(line.includes(mem) && line.includes('settings.local.json 的 autoMemoryDirectory') && /\d{4}-\d{2}-\d{2}/.test(line), '应有目录/来源/日期一行:' + line);
  assert(/共享索引MARK/.test(ctx) && /写回规则/.test(ctx), '应注入索引和写回规则');
});
t('8h.6 session-start 简报带记忆位置一行;解析不到就不说', () => {
  const home = memHome('start');
  const proj = path.join(TMP, 'memloc', 'start', 'proj');
  fs.mkdirSync(proj, { recursive: true });
  const sb = path.join(TMP, 'memloc', 'start', '.yide');
  fs.mkdirSync(path.join(sb, 'core'), { recursive: true });
  for (const f of ['identity.md', 'hard-rules.md', 'charter.md']) fs.copyFileSync(path.join(ROOT, 'templates', 'brain', 'core', f), path.join(sb, 'core', f));
  fs.writeFileSync(path.join(sb, 'INDEX.md'), '# index');
  const run = () => JSON.parse(execFileSync('node', [path.join(SCRIPTS, 'session-start.js')], {
    input: '{}', encoding: 'utf8', env: memEnv(home, { YIDE_HOME: sb, CLAUDE_PLUGIN_ROOT: ROOT, CLAUDE_PROJECT_DIR: proj }),
  })).hookSpecificOutput.additionalContext;
  assert(!/项目记忆按配置/.test(run()), '什么都解析不到不该加行');
  const mem = path.join(TMP, 'memloc', 'start', 'mem');
  memSettings(proj, 'settings.local.json', { autoMemoryDirectory: mem });
  assert(/⚠️ 项目记忆按配置在 .*没有 MEMORY\.md/.test(run()), '配了但没 MEMORY.md 应给警告行');
  memIndex(mem);
  const line = run().split('\n').find(l => l.startsWith('项目记忆按配置在')) || '';
  assert(line.includes(mem) && line.includes('settings.local.json') && /\d{4}-\d{2}-\d{2}/.test(line), '应有目录/来源/日期一行:' + line);
});

// === 8f. guid-find(2026-07-02 audit Phase 4)===
t('4.3 guid-find:asset→GUID 解析、反查引用者、跳过自身 .meta', () => {
  const { resolveGuid, findReferencers } = require(path.join(SCRIPTS, 'guid-find.js'));
  const pr = path.join(TMP, 'guidproj');
  const A = path.join(pr, 'Assets');
  fs.mkdirSync(path.join(A, 'Art'), { recursive: true });
  const GUID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  fs.writeFileSync(path.join(A, 'Art', 'Tex.png'), 'PNGDATA');
  fs.writeFileSync(path.join(A, 'Art', 'Tex.png.meta'), `fileFormatVersion: 2\nguid: ${GUID}\n`);
  fs.writeFileSync(path.join(A, 'User.mat'), `Material:\n  m_Texture: {fileID: 2800000, guid: ${GUID}, type: 3}\n`);
  fs.writeFileSync(path.join(A, 'Unrelated.mat'), `Material:\n  m_Texture: {fileID: 0}\n`);
  // 解析:路径 → GUID(读 .meta)
  assert(resolveGuid('Assets/Art/Tex.png', pr) === GUID, '应从 .meta 解析出 GUID');
  assert(resolveGuid(GUID.toUpperCase(), pr) === GUID, '直接给 GUID 应原样(小写)返回');
  // 反查:User.mat 引用,Unrelated.mat 不引用,Tex.png.meta(定义)不算引用
  const refs = findReferencers(GUID, pr).map(p => path.basename(p));
  assert(refs.includes('User.mat'), '应命中引用者 User.mat');
  assert(!refs.includes('Unrelated.mat'), '不引用的不该命中');
  assert(!refs.includes('Tex.png.meta'), 'GUID 自身的 .meta 是定义不算引用');
});

// === 8d. 更新闭环 + 注入瘦身(2026-07-02 audit Phase 2)===
t('2.1/2.2 migrate:干净→stamp true+删废弃;有冲突→stamp false+不打戳', () => {
  const mb = path.join(TMP, 'migbrain', '.yide');
  fs.mkdirSync(path.join(mb, 'core'), { recursive: true });
  fs.mkdirSync(path.join(mb, '.meta'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'templates', 'brain', 'core', 'identity.md'), path.join(mb, 'core', 'identity.md'));
  fs.copyFileSync(path.join(ROOT, 'templates', 'brain', 'core', 'hard-rules.md'), path.join(mb, 'core', 'hard-rules.md'));
  fs.writeFileSync(path.join(mb, 'core', 'charter.md'), 'dead dup'); // 废弃残留(REMOVED)
  const mig = (dir, apply) => JSON.parse(execFileSync('node', apply ? [path.join(SCRIPTS, 'migrate.js'), '--apply'] : [path.join(SCRIPTS, 'migrate.js')], { encoding: 'utf8', env: Object.assign({}, process.env, { YIDE_HOME: dir, CLAUDE_PLUGIN_ROOT: ROOT }) }));
  let r = mig(mb, false);
  assert(r.removed.includes('core/charter.md'), 'plan 应报废弃 core/charter.md');
  assert(fs.existsSync(path.join(mb, 'core', 'charter.md')), 'plan 不删文件');
  r = mig(mb, true);
  assert(r.stamped === true, '干净→应打戳');
  assert(!fs.existsSync(path.join(mb, 'core', 'charter.md')), 'apply 应删废弃 core/charter.md');
  assert((fs.readFileSync(path.join(mb, '.meta', 'plugin-version.txt'), 'utf8') || '').trim().length > 0, 'apply 干净应写版本戳');
  // 冲突:SHIPPED 文件被用户改 + 旧 base 与模板不同 → 冲突 → 不打戳
  const cb = path.join(TMP, 'migconf', '.yide');
  fs.mkdirSync(path.join(cb, '.meta', 'shipped-base', 'style'), { recursive: true });
  fs.mkdirSync(path.join(cb, 'style'), { recursive: true });
  fs.writeFileSync(path.join(cb, 'style', 'unity.md'), 'USER MODIFIED UNITY');
  fs.writeFileSync(path.join(cb, '.meta', 'shipped-base', 'style', 'unity.md'), 'OLD BASE DIFFERENT');
  const rc = mig(cb, true);
  assert(rc.conflicts.some(c => c.file === 'style/unity.md'), 'style/unity.md 应判冲突');
  assert(rc.stamped === false, '有冲突→不打戳');
  assert(!fs.existsSync(path.join(cb, '.meta', 'plugin-version.txt')), '有冲突不写版本戳');
});
t('2.4 charter-extra 软上限:超 4000 截断+提示;未超原样', () => {
  const { resolve } = require(path.join(SCRIPTS, 'resolve.js'));
  const rb = path.join(TMP, 'capbrain', '.yide');
  fs.mkdirSync(path.join(rb, 'core'), { recursive: true });
  fs.writeFileSync(path.join(rb, 'core', 'charter-extra.md'), 'x'.repeat(5000));
  let out = resolve('charter', ROOT, rb);
  assert(/已截断/.test(out), '超上限应截断并提示');
  assert(!out.includes('x'.repeat(4500)), '应真的截断到上限');
  fs.writeFileSync(path.join(rb, 'core', 'charter-extra.md'), 'yideShortRule 保留我');
  out = resolve('charter', ROOT, rb);
  assert(/yideShortRule 保留我/.test(out) && !/已截断/.test(out), '未超上限应原样保留');
});
t('2.5 ER 专属常驻只在 ER 会话注入(charter-extra-er)', () => {
  const { extractionContext } = require(path.join(SCRIPTS, 'extraction-context.js'));
  const eb = path.join(TMP, 'erbrain2', '.yide');
  fs.mkdirSync(path.join(eb, 'core'), { recursive: true });
  fs.writeFileSync(path.join(eb, 'core', 'charter-extra-er.md'), '<!-- c -->\n\n**ER 主程 mindset**:ER专属测试标记。');
  const er = extractionContext(eb, '/x/extraction-raiders', ROOT) || '';
  assert(/ER专属测试标记/.test(er), 'ER 会话应注入 charter-extra-er');
  assert(!/<!--/.test(er), '应剥掉文件头注释');
  const non = extractionContext(eb, '/x/some-other-game', ROOT) || '';
  assert(!/ER专属测试标记/.test(non), '非 ER 会话不注入 ER 专属');
});

// === 8. 安全加固(2026-07-02 audit Phase 0)===
t('0.1 换行分段:多行命令第二行的危险命令不放行', () => {
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git status\nrm -rf /tmp/x' } }) === 'defer', 'git status\\nrm -rf 整条应 defer(换行也切段)');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'ls\r\nrm -rf x' } }) === 'defer', 'CRLF 也应切段');
});
t('0.2 find/sort 写形态回落审批;只读形态仍放行', () => {
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'find . -name *.tmp -delete' } }) === 'defer', 'find -delete 应 defer');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'find . -exec rm {} ;' } }) === 'defer', 'find -exec 应 defer');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'sort -o victim.txt in.txt' } }) === 'defer', 'sort -o 应 defer');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'sort -ovictim.txt in.txt' } }) === 'defer', 'sort -o<file> 应 defer');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'find . -name *.cs' } }) === 'allow', 'find 只读应放行');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'sort in.txt' } }) === 'allow', 'sort 只读应放行');
});
t('0.2 git 可写子命令:纯查询放行、创建/改写回落(撞红线⑧)', () => {
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git branch feature-x' } }) === 'defer', 'git branch <名> 建分支应 defer');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git branch -d old' } }) === 'defer', 'git branch -d 删分支应 defer');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git config user.email x@y.com' } }) === 'defer', 'git config 写值应 defer');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git tag v1.0' } }) === 'defer', 'git tag 建标签应 defer');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git remote add o http://x' } }) === 'defer', 'git remote add 应 defer');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git reflog expire --all' } }) === 'defer', 'git reflog expire 应 defer');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git branch' } }) === 'allow', 'git branch 列表应放行');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git branch -a -v' } }) === 'allow', 'git branch -a 只读应放行');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git config -l' } }) === 'allow', 'git config -l 应放行');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git remote -v' } }) === 'allow', 'git remote -v 应放行');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git tag' } }) === 'allow', 'git tag 列表应放行');
});
t('0.3 hooks.json PreToolUse 覆盖 PowerShell;PS 只走 deny 不自动放行', () => {
  const h = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
  assert(/\bPowerShell\b/.test(h.hooks.PreToolUse[0].matcher), 'PreToolUse matcher 应含 PowerShell');
  const pb = path.join(TMP, 'psbrain', '.yide');
  fs.mkdirSync(path.join(pb, '.meta'), { recursive: true });
  fs.writeFileSync(path.join(pb, '.meta', 'hook-rules.json'), JSON.stringify({ rules: [{ pattern: 'Remove-Item.*-Recurse', reason: '危险删除', tools: ['*'] }] }));
  assert(preToolDecision({ tool_name: 'PowerShell', tool_input: { command: 'Remove-Item -Recurse -Force x' } }, { YIDE_HOME: pb }) === 'deny', 'PS 危险命令应被 deny 层拦(blob 收集不挑字段名)');
  assert(preToolDecision({ tool_name: 'PowerShell', tool_input: { command: 'Get-ChildItem' } }) === 'defer', 'PS 一律不自动放行,回落审批');
});
t('0.4 MCP allow 整词匹配:forget/budget 不因含 get 被误放', () => {
  assert(preToolDecision({ tool_name: 'mcp__x__forget_cache', tool_input: {} }) === 'defer', 'forget_cache 不该因子串 get 放行');
  assert(preToolDecision({ tool_name: 'mcp__x__budget_report', tool_input: {} }) === 'defer', 'budget_report 不该因子串 get 放行');
  assert(preToolDecision({ tool_name: 'mcp__x__get_state', tool_input: {} }) === 'allow', 'get_state 整词命中应放行');
  assert(preToolDecision({ tool_name: 'mcp__coplay__get_game_object_info', tool_input: {} }) === 'allow', 'get_game_object_info 应放行');
});

// === 9. Stop/SubagentStop 收尾审计(完成声明 vs 验证证据)===
// 跑 stop-audit.js:构造临时 transcript + hook 输入,返回 'block'|'pass'(pass=空输出放行)。
function stopAudit(hookInput) {
  const out = execFileSync('node', [path.join(SCRIPTS, 'stop-audit.js')], {
    input: JSON.stringify(hookInput), encoding: 'utf8',
  }).trim();
  if (!out) return 'pass';
  try { return JSON.parse(out).decision === 'block' ? 'block' : 'pass'; } catch { return 'pass'; }
}
// 把 entry 数组写成 JSONL transcript,返回路径。
function writeTranscript(name, entries) {
  const fp = path.join(TMP, 'transcript-' + name + '.jsonl');
  fs.writeFileSync(fp, entries.map(e => JSON.stringify(e)).join('\n') + '\n');
  return fp;
}
function asstText(text) { return { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } }; }
function asstTool(name, input) { return { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name, input: input || {} }] } }; }

t('9.1 完成声明 + 无验证 → block', () => {
  const tp = writeTranscript('claim-noverify', [
    { type: 'user', message: { role: 'user', content: '把这个修一下' } },
    asstTool('Edit', { file_path: '/x.cs', new_string: 'y' }),
    asstText('已修复并验证,一切正常。'),
  ]);
  assert(stopAudit({ transcript_path: tp, stop_hook_active: false, hook_event_name: 'Stop' }) === 'block', '声明+无验证应 block');
});
t('9.2 完成声明 + coplay tool_use → 放行', () => {
  const tp = writeTranscript('claim-coplay', [
    asstTool('mcp__coplay-mcp__play_game', {}),
    asstText('测试通过,功能正常。'),
  ]);
  assert(stopAudit({ transcript_path: tp, stop_hook_active: false }) === 'pass', '有 coplay 验证应放行');
});
t('9.2b 完成声明 + Bash npm test → 放行', () => {
  const tp = writeTranscript('claim-npmtest', [
    asstTool('Bash', { command: 'npm test' }),
    asstText('all tests passed.'),
  ]);
  assert(stopAudit({ transcript_path: tp, stop_hook_active: false }) === 'pass', 'npm test 应算验证放行');
});
t('9.3 无完成声明 → 放行', () => {
  const tp = writeTranscript('noclaim', [
    asstText('我改了几个文件,你自己再看看对不对,我没跑过。'),
  ]);
  assert(stopAudit({ transcript_path: tp, stop_hook_active: false }) === 'pass', '无声明应放行');
});
t('9.4 stop_hook_active=true → 放行(防死循环)', () => {
  const tp = writeTranscript('active', [asstText('测试通过。')]);
  assert(stopAudit({ transcript_path: tp, stop_hook_active: true }) === 'pass', '续跑必须放行');
});
t('9.5 transcript 不存在 → 放行不抛错', () => {
  assert(stopAudit({ transcript_path: path.join(TMP, 'no-such-transcript.jsonl'), stop_hook_active: false }) === 'pass', '读不到应静默放行');
  assert(stopAudit({}) === 'pass', '缺 transcript_path 也应放行');
});
t('9.6 标 UNVERIFIED 是合规出口 → 放行', () => {
  const tp = writeTranscript('unverified', [
    asstTool('Edit', { file_path: '/x.cs', new_string: 'y' }),
    asstText('改动完成,但编译验证做不了,标 UNVERIFIED:Coplay MCP 不可用。'),
  ]);
  assert(stopAudit({ transcript_path: tp, stop_hook_active: false }) === 'pass', 'UNVERIFIED 标注不该被当成完成声明 block');
});

// 9.7–9.10 持锁闸:本会话拿过 Unity 锁,收尾时锁还在自己名下才拦。
function fakeUnityRoot(name, locks) {
  const root = path.join(TMP, 'unityroot-' + name);
  fs.mkdirSync(path.join(root, 'Library'), { recursive: true });
  for (const [kind, owner] of Object.entries(locks || {})) {
    fs.writeFileSync(path.join(root, 'Library', 'cargo_' + kind + '.lock'),
      JSON.stringify({ owner, phase: kind, since: '2026-12-15T09:00:00Z', eta: '2026-12-15T09:25:00Z', note: 'test' }) + '\n');
  }
  return root;
}
t('9.7 拿过 Play 锁、收尾时还在自己名下 → block', () => {
  const root = fakeUnityRoot('held', { play: 'lock-t1' });
  const tp = writeTranscript('lock-held', [
    { type: 'user', message: { role: 'user', content: '进去测一下' } },
    asstTool('Bash', { command: 'OWNER=lock-t1 Tools/cargo_lock.sh acquire play verify 30 "round1" || exit 1' }),
    asstText('第一轮测了一半,先停一下。'),
  ]);
  assert(stopAudit({ session_id: 'lock-t1', transcript_path: tp, cwd: root, stop_hook_active: false }) === 'block', '持锁收尾应 block');
});
t('9.8 锁已经放了 → 放行', () => {
  const root = fakeUnityRoot('released', {});
  const tp = writeTranscript('lock-released', [
    asstTool('Bash', { command: 'OWNER=lock-t2 Tools/cargo_lock.sh acquire play verify 30 x && run; OWNER=lock-t2 Tools/cargo_lock.sh release play' }),
    asstText('这一轮跑完了,问题清单在下面。'),
  ]);
  assert(stopAudit({ session_id: 'lock-t2', transcript_path: tp, cwd: root, stop_hook_active: false }) === 'pass', '锁文件不在应放行');
});
t('9.9 锁在别人名下 → 放行', () => {
  const root = fakeUnityRoot('others', { play: 'someone-else' });
  const tp = writeTranscript('lock-others', [
    asstTool('Bash', { command: 'OWNER=lock-t3 Tools/cargo_lock.sh acquire play verify 30 x' }),
    asstText('拿不到锁,先做离线的。'),
  ]);
  assert(stopAudit({ session_id: 'lock-t3', transcript_path: tp, cwd: root, stop_hook_active: false }) === 'pass', '别人的锁不该拦我');
});
t('9.10 只替别人 release 过、没拿过锁 → 放行;命令里带工程路径也认得出', () => {
  const root = fakeUnityRoot('lead', { play: 'zombie-line' });
  const tpLead = writeTranscript('lock-lead', [
    asstTool('Bash', { command: 'OWNER=zombie-line Tools/cargo_lock.sh release play' }),
    asstText('僵尸锁放掉了。'),
  ]);
  assert(stopAudit({ session_id: 'lock-t4', transcript_path: tpLead, cwd: root, stop_hook_active: false }) === 'pass', '只 release 不算持有人');
  const root2 = fakeUnityRoot('bypath', { compile: 'lock-t5' });
  const tpPath = writeTranscript('lock-bypath', [
    asstTool('Bash', { command: 'cd "' + root2.replace(/\\/g, '/') + '" && OWNER=lock-t5 Tools/cargo_lock.sh acquire compile compile 8 merge' }),
    asstText('补丁写进去了。'),
  ]);
  assert(stopAudit({ session_id: 'lock-t5', transcript_path: tpPath, cwd: TMP, stop_hook_active: false }) === 'block', 'cwd 不在工程里时靠命令里的 cd 找到锁');
});

// === 10. honesty(诚实性)lint 规则:欺骗指纹当场点破,不受 expertLevel 过滤,Mock 路径跳过 ===
const { lint } = require(path.join(SCRIPTS, 'lint-unity.js'));
const hasRule = (fs2, rule) => fs2.some(f => f.rule === rule);
t('honesty-fake-comment:命中欺骗性注释', () => {
  const src = 'void Load(){\n    // simulate server call for now\n    var x = 1;\n}';
  assert(hasRule(lint(src, {}), 'honesty-fake-comment'), '应命中 simulate/for now 注释');
  assert(hasRule(lint('/* placeholder — stub for now */\nint N=0;', {}), 'honesty-fake-comment'), '块注释也应命中');
});
t('honesty-fake-comment:正常注释不误报、同名代码标识符不误报', () => {
  assert(!hasRule(lint('// increment the retry counter and clamp\nint c = c + 1;', {}), 'honesty-fake-comment'), '正常注释不该报');
  assert(!hasRule(lint('var placeholder = GetSlot();\nfake(x);', {}), 'honesty-fake-comment'), '代码里的标识符(非注释)不该报');
});
t('honesty-swallowed-catch:空 catch / 只 return 默认值命中', () => {
  assert(hasRule(lint('try { Do(); } catch { }', {}), 'honesty-swallowed-catch'), '空 catch 应命中');
  assert(hasRule(lint('try { Do(); } catch (Exception e) {\n    // ignore\n}', {}), 'honesty-swallowed-catch'), '只含注释的 catch 应命中');
  assert(hasRule(lint('try { Save(); } catch (Exception e) {\n    return null;\n}', {}), 'honesty-swallowed-catch'), 'catch 里只 return null 应命中');
  assert(hasRule(lint('try { Save(); } catch { return false; }', {}), 'honesty-swallowed-catch'), 'catch 里只 return false 应命中');
});
t('honesty-swallowed-catch:有日志/有 rethrow 的 catch 不误报', () => {
  assert(!hasRule(lint('try { Do(); } catch (Exception e) {\n    Debug.Log(e);\n}', {}), 'honesty-swallowed-catch'), '有 Debug.Log 不该报');
  assert(!hasRule(lint('try { Do(); } catch (Exception e) {\n    GameLogger.Error(e);\n}', {}), 'honesty-swallowed-catch'), '有 Logger 调用不该报');
  assert(!hasRule(lint('try { Do(); } catch (Exception e) {\n    Cleanup();\n    throw;\n}', {}), 'honesty-swallowed-catch'), '有实质语句/rethrow 不该报');
});
t('honesty:Mock/测试/CoplayTemp 路径跳过(fake/stub 正当)', () => {
  const src = '// fake server for now\ntry { Do(); } catch { }';
  assert(hasRule(lint(src, { filePath: 'Assets/Scripts/Net/Client.cs' }), 'honesty-fake-comment'), '普通路径应报');
  for (const fp of ['Assets/Tests/ClientTests.cs', 'Assets/Mock/FakeApi.cs', 'Assets/mocks/x.cs', 'Assets/Editor/CoplayTemp/Probe.cs']) {
    const f = lint(src, { filePath: fp });
    assert(!hasRule(f, 'honesty-fake-comment') && !hasRule(f, 'honesty-swallowed-catch'), '路径含 test/mock/coplaytemp 应跳过 honesty:' + fp);
  }
});
t('honesty:expertLevel=expert 仍报(不受档过滤)', () => {
  const src = '// pretend we saved it\ntry { Save(); } catch { return; }';
  const f = lint(src, { expertLevel: 'expert' });
  assert(hasRule(f, 'honesty-fake-comment'), 'expert 档 fake-comment 仍应报');
  assert(hasRule(f, 'honesty-swallowed-catch'), 'expert 档 swallowed-catch 仍应报');
});

// === 11. scope 契约 + 覆盖度/留尾闸门(治"任务不做完就收工")===
const scope = require(path.join(SCRIPTS, 'scope.js'));
function userText(text) { return { type: 'user', message: { role: 'user', content: text } }; }
const OK = 'node -e "process.exit(0)"';
const BAD = 'node -e "process.exit(1)"';

t('11.1 register 登记后 unresolved 列出 open 条目', () => {
  scope.register('s-reg', [{ what: '改 A', verify: OK }, { what: '改 B' }], true);
  assert(scope.unresolved('s-reg').length === 2, '刚登记应两条未处理');
  assert(scope.getScope('s-nope') === null, '没登记的会话应为 null');
});
t('11.2 check:退出码 0 → pass,非 0 → fail(fail 仍算未完成)', () => {
  scope.register('s-chk', [{ what: '好的', verify: OK }, { what: '坏的', verify: BAD }], true);
  scope.check('s-chk');
  const items = scope.getScope('s-chk').items;
  assert(items[0].state === 'pass', '退出 0 应 pass,实为 ' + items[0].state);
  assert(items[1].state === 'fail', '非 0 应 fail,实为 ' + items[1].state);
  assert(scope.unresolved('s-chk').length === 1, 'fail 必须仍算未完成');
});
t('11.3 attest/waive 强制要具体文字,空话拒绝', () => {
  scope.register('s-mark', [{ what: 'Play 目测' }], true);
  let threw = false;
  try { scope.mark('s-mark', '1', 'attested', '', '证据'); } catch { threw = true; }
  assert(threw, '空证据应抛错');
  scope.mark('s-mark', '1', 'attested', 'Editor.log 第 88 行 [WaveDone] 计数 3/3');
  assert(scope.unresolved('s-mark').length === 0, 'attested 应算已处理');
});
t('11.4 覆盖度闸门:有 open 条目 → block;全部收敛 → 放行(block 模式)', () => withGates({ scope: { mode: 'block' } }, () => {
  const tp = writeTranscript('scope-open', [userText('做三件事'), asstText('第一件改好了。')]);
  scope.register('s-gate', [{ what: '改 A', verify: OK }, { what: '改 B', verify: BAD }], true);
  scope.check('s-gate');
  assert(stopAudit({ transcript_path: tp, session_id: 's-gate', stop_hook_active: false }) === 'block', '有 fail 条目应 block');
  scope.mark('s-gate', '2', 'waived', '勾哥说 B 这轮不做了');
  assert(stopAudit({ transcript_path: tp, session_id: 's-gate', stop_hook_active: false }) === 'pass', '全部收敛应放行');
}));
t('11.5 覆盖度闸门在 stop_hook_active=true 时仍拦(与诚实度闸门的关键区别)(block 模式)', () => withGates({ scope: { mode: 'block' } }, () => {
  const tp = writeTranscript('scope-active', [userText('做完'), asstText('先到这。')]);
  scope.register('s-active', [{ what: '还没做的事' }], true);
  assert(stopAudit({ transcript_path: tp, session_id: 's-active', stop_hook_active: true }) === 'block', '续跑也要拦,否则一次 block 后闸门失效');
}));
t('11.6 空转退化:连拦两次没进展后放行(不撞 8 次硬上限)(block 模式)', () => withGates({ scope: { mode: 'block' } }, () => {
  const tp = writeTranscript('scope-loop', [userText('做'), asstText('还没做完。')]);
  scope.register('s-loop', [{ what: '死活做不完的事' }], true);
  const seq = [1, 2, 3].map(() => stopAudit({ transcript_path: tp, session_id: 's-loop', stop_hook_active: true }));
  assert(seq[0] === 'block' && seq[1] === 'block', '前两次应拦,实为 ' + seq.join(','));
  assert(seq[2] === 'pass', '毫无进展时第三次应退化放行,实为 ' + seq[2]);
}));
t('11.7 留尾闸门已删:收尾问"要不要继续"不再被拦(2026-10-30)', () => {
  const tp = writeTranscript('tail-ask', [userText('把这块做了'), asstTool('Edit', { file_path: '/x.cs', new_string: 'y' }),
    asstText('A 和 B 改好了,C 那块要不要我继续?')]);
  assert(stopAudit({ transcript_path: tp, session_id: 's-tail', stop_hook_active: false }) === 'pass', '问用户要不要继续不该被拦');
});
t('11.8 留尾闸门:走 AskUserQuestion 的正当拍板 → 放行', () => {
  const tp = writeTranscript('tail-popup', [userText('把这块做了'), asstTool('AskUserQuestion', {}),
    asstText('要不要继续做 C?我给了选项。')]);
  assert(stopAudit({ transcript_path: tp, session_id: 's-popup', stop_hook_active: false }) === 'pass', '弹窗拍板不该被拦');
});
t('11.9 留尾闸门不误伤正常汇报', () => {
  const tp = writeTranscript('tail-clean', [userText('改一下'), asstText('三处都改完了,顺带发现 Foo 有个旧 bug,记在这里没动它。')]);
  assert(stopAudit({ transcript_path: tp, session_id: 's-clean', stop_hook_active: false }) === 'pass', '正常汇报不该被拦');
});
t('11.10 诚实度闸门收窄到本回合:不能白嫖上一回合的验证', () => {
  const tp = writeTranscript('turn-scoped', [
    userText('先做第一件'), asstTool('mcp__coplay-mcp__play_game', {}), asstText('第一件验证过了。'),
    userText('再改一处'), asstTool('Edit', { file_path: '/x.cs', new_string: 'y' }), asstText('已修复并验证。'),
  ]);
  assert(stopAudit({ transcript_path: tp, session_id: 's-turn', stop_hook_active: false }) === 'block', '本回合无验证应 block(旧逻辑会白嫖上回合的 play_game)');
});
t('11.11 诚实度闸门不误伤纯讨论回合(没改文件)', () => {
  const tp = writeTranscript('turn-talk', [
    userText('先做'), asstTool('Edit', { file_path: '/x.cs', new_string: 'y' }), asstText('改了。'),
    userText('解释一下刚才那个改动'), asstText('之前那轮测试通过,原因是 xxx。'),
  ]);
  assert(stopAudit({ transcript_path: tp, session_id: 's-talk', stop_hook_active: false }) === 'pass', '没改文件的讨论回合不该被拦');
});
t('11.12 scope CLI 端到端(set → check → status)', () => {
  const run = (args) => execFileSync('node', [path.join(SCRIPTS, 'scope.js')].concat(args), { encoding: 'utf8', env: process.env });
  run(['set', '--session', 's-cli', '--json', JSON.stringify([{ what: 'CLI 条目', verify: OK }])]);
  run(['check', '--session', 's-cli']);
  const st = JSON.parse(run(['status', '--session', 's-cli']));
  assert(st.items.length === 1 && st.items[0].state === 'pass', 'CLI 走完应为 pass,实为 ' + JSON.stringify(st.items));
});

// === 12. 会话命名(SessionStart 底标 + 首句粗取 + 模型 set 下一句生效 + resume 保留)===
t('12.1 会话标题:底标保留,目标名前缀,模型名下一句生效,resume 不丢', () => {
  const tb = path.join(TMP, 'titlebrain', '.yide');
  fs.mkdirSync(path.join(tb, 'core'), { recursive: true });
  for (const f of ['identity.md', 'hard-rules.md', 'charter.md']) fs.copyFileSync(path.join(ROOT, 'templates', 'brain', 'core', f), path.join(tb, 'core', f));
  fs.writeFileSync(path.join(tb, 'INDEX.md'), '# index');
  const env = Object.assign({}, process.env, { YIDE_HOME: tb, CLAUDE_PLUGIN_ROOT: ROOT, CLAUDE_PROJECT_DIR: TMP });
  const sid = 's-title';
  const start = () => JSON.parse(execFileSync('node', [path.join(SCRIPTS, 'session-start.js')], { input: JSON.stringify({ session_id: sid }), encoding: 'utf8', env })).hookSpecificOutput.sessionTitle;
  const prompt = (p) => { const o = execFileSync('node', [path.join(SCRIPTS, 'user-prompt-submit.js')], { input: JSON.stringify({ session_id: sid, prompt: p }), encoding: 'utf8', env }).trim(); return o ? JSON.parse(o).hookSpecificOutput : {}; };
  const base = start();
  assert(/已就位 · \d{4}-\d{2}-\d{2}$/.test(base), '首个标题应是底标,实为 ' + base);
  const h1 = prompt('我想要给翼德加个会话命名功能,保留时间戳');
  assert(h1.sessionTitle === '给翼德加个会话命名功能_' + base, '首句应粗取名字,实为 ' + h1.sessionTitle);
  const c1 = h1.additionalContext || '';
  assert(c1.includes('session-title.js') && c1.includes('set --session ' + sid) && c1.includes('系统:具体事'), '首句应提醒模型按「系统:具体事」起名(勾哥 11-19),实为 ' + c1);
  const setOut = execFileSync('node', [path.join(SCRIPTS, 'session-title.js'), 'set', '--session', sid, '翼德：会话命名优化'], { encoding: 'utf8', env });
  assert(setOut.includes('完整标题:翼德:会话命名优化_' + base), 'set 应打印完整标题(全角冒号归一成半角),实为 ' + setOut);
  const h2 = prompt('继续');
  assert(h2.sessionTitle === '翼德:会话命名优化_' + base, '模型名应在下一句生效,实为 ' + h2.sessionTitle);
  assert(!(h2.additionalContext || '').includes('session-title.js'), '起名提醒只给一次');
  const h3 = prompt('再看看');
  assert(!h3.sessionTitle, '标题没变就不重复下发');
  assert(start() === '翼德:会话命名优化_' + base, 'resume 应保留目标名和原底标');
});
t('12.2 粗取名字:口头前缀去掉、短回复/命令不取、不留半个英文词', () => {
  const { guessGoal } = require(path.join(SCRIPTS, 'session-title.js'));
  assert(guessGoal('帮我修一下金币HUD越来越大的bug') === '修一下金币HUD越来越大', '截 12 字,实为 ' + guessGoal('帮我修一下金币HUD越来越大的bug'));
  assert(guessGoal('继续') === '' && guessGoal('/loop 5m') === '' && guessGoal('ok') === '', '短回复/命令不应取名');
  assert(guessGoal('现在翼德给每个session起名的方式不太好读') === '现在翼德给每个', '截点在英文词中间应退到词头,实为 ' + guessGoal('现在翼德给每个session起名的方式不太好读'));
  assert(guessGoal('把w1 w2都更新到main') === '把w1 w2都更新到', '同上,实为 ' + guessGoal('把w1 w2都更新到main'));
});

// === 13. skill 闸机制:配了闸的那类操作前,本会话必须已加载指定 skill(默认不开闸,这里用显式配置测)===
t('13.1 skill 闸(显式配置,block 模式):没加载拦、加载放行、非 Blender 不误伤、读不到 transcript 不拦', () => {
  const no = path.join(TMP, 'tx_no.jsonl'), yes = path.join(TMP, 'tx_yes.jsonl');
  fs.writeFileSync(no, JSON.stringify({ message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'x/reference-replicate/SKILL.md' } }] } }) + '\n');
  fs.writeFileSync(yes, JSON.stringify({ message: { content: [{ type: 'tool_use', id: 'a', name: 'Skill', input: { skill: 'yide:reference-replicate' } }] } }) + '\n');
  const bl = '"C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b a.blend --factory-startup -P gen/x.py -- --k v';
  const gb = path.join(TMP, 'gatebrain', '.yide');
  fs.mkdirSync(path.join(gb, '.meta'), { recursive: true });
  fs.writeFileSync(path.join(gb, '.meta', 'skill-gates.json'), JSON.stringify({ gates: [
    { id: 'blender-needs-reference-replicate', skill: 'yide:reference-replicate',
      tools: ['Bash', 'PowerShell'], patterns: ['blender', '\\s-b\\s', '\\s(-P|--python|--python-expr)\\s'] },
    { id: 'blender-mcp-needs-reference-replicate', skill: 'yide:reference-replicate',
      tools: ['mcp__blender__execute_blender_code', 'mcp__blender__execute_blender_code_for_cli'] },
  ] }));
  fs.writeFileSync(path.join(gb, '.meta', 'gates.json'), JSON.stringify({ skill: { mode: 'block' } })); // 这里测 block 模式
  const d = (tool, ti, tx) => preToolDecision({ tool_name: tool, tool_input: ti, transcript_path: tx }, { YIDE_HOME: gb });
  assert(d('Bash', { command: bl }, no) === 'deny', '没加载(只 Read 过 SKILL.md)应拦');
  assert(d('PowerShell', { command: "& 'C:/b/blender.exe' -b a.blend -P s.py" }, no) === 'deny', 'PowerShell 也应拦');
  assert(d('mcp__blender__execute_blender_code', { code: 'import bpy' }, no) === 'deny', 'Blender MCP 也应拦');
  assert(d('Bash', { command: bl }, yes) !== 'deny', '加载过应放行');
  assert(d('Bash', { command: 'grep -P foo blender_log.txt' }, no) === 'allow', 'grep -P 不应误伤');
  assert(d('Bash', { command: bl }, path.join(TMP, 'missing.jsonl')) !== 'deny', '读不到 transcript 不拦');
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: bl }, transcript_path: no }, { YIDE_HOME: gb, YIDE_HOST: 'codex' }) !== 'deny', 'Codex 跳过');
});

// 13.2–13.9 闸门配置(gates.js):默认值 = 以前的常量;.meta/gates.json 覆盖;block / remind / off 三种模式。
const gatesMod = require(path.join(SCRIPTS, 'gates.js'));
// 建一个只带 .meta 覆盖文件的临时大脑;conf 是字符串就原样写(测坏 JSON),null 不写 gates.json。
// 函数声明会提升,11.4–11.6 也用它(所以不用模块级计数变量)。
function gatesBrain(conf, extra) {
  const dir = path.join(fs.mkdtempSync(path.join(TMP, 'gatesbrain-')), '.yide');
  fs.mkdirSync(path.join(dir, '.meta'), { recursive: true });
  if (conf !== null && conf !== undefined) fs.writeFileSync(path.join(dir, '.meta', 'gates.json'), typeof conf === 'string' ? conf : JSON.stringify(conf));
  for (const [name, body] of Object.entries(extra || {})) fs.writeFileSync(path.join(dir, '.meta', name), JSON.stringify(body));
  return dir;
}
// 临时把本进程(及 stopAudit 起的子进程)的大脑换成带覆盖文件的那个。
function withGates(conf, fn) {
  const old = process.env.YIDE_HOME;
  process.env.YIDE_HOME = gatesBrain(conf);
  try { return fn(); } finally { process.env.YIDE_HOME = old; }
}
function loadGates(conf) { return withGates(conf, () => gatesMod.load()); }
// 跑 hook 拿原始输出(null = 空输出)。
function hookOut(script, input, env) {
  const out = execFileSync('node', [path.join(SCRIPTS, script)], {
    input: JSON.stringify(input), env: Object.assign({}, process.env, env || {}), encoding: 'utf8',
  }).trim();
  try { return out ? JSON.parse(out) : null; } catch { return null; }
}
const preDeny = (input, env) => { const o = hookOut('pre-tool-use.js', input, env); return o && o.hookSpecificOutput && o.hookSpecificOutput.permissionDecision === 'deny' ? o.hookSpecificOutput.permissionDecisionReason : null; };
const stopBlock = (input, env) => { const o = hookOut('stop-audit.js', input, env); return o && o.decision === 'block' ? o.reason : null; };

t('13.2 闸门默认值与搬出前的常量逐字相同(含 (?<!un)verified 后顾)', () => {
  const g = loadGates(null);
  const same = (re, lit) => assert(re instanceof RegExp && re.source === lit.source && re.flags === lit.flags, '正则不同:' + (re && re.source));
  same(g.rewrite.codeExt, /\.(cs|shader|hlsl|cginc|compute|js|mjs|cjs|ts|tsx|py|uss|uxml)$/i);
  same(g.rewrite.okPrompt, /重构|重写|推倒|重做|删|移除|替换|换成|整个|全部改|精简|简化|清理|清空|拆掉|合并|rewrite|refactor|remove|delete|replace|simplify|clean ?up|同意|批准|go ahead/i);
  same(g.honesty.claim, /(已接通|接通了|部署完成|部署成功|已部署|测试通过|全部通过|验证通过|验收通过|已验证|修复完成|已修复并验证|(?<!un)verified|all tests pass(ed)?|tests? pass(ed)?|deployed successfully|works as expected)/i);
  // verifyCmd / codexVerify 在 fix-gates 改过:前者改成从命令词开头匹配并补了 jest 等,后者只留工具名(shell 命令交给 verifyCmd)
  same(g.honesty.verifyCmd, /((npm|pnpm|yarn) (run )?test|(npm|pnpm|yarn) run [^ ]*(test|deploy)|node .*test|dotnet (test|build)|pytest|python3? -m pytest|go test|cargo test|jest|vitest|mocha|ugs |unity (cmd|test|status)|[^ ]*deploy|curl |Invoke-RestMethod|Invoke-WebRequest)/i);
  same(g.honesty.coplayReadonly, /^mcp__coplay[^_]*__(get_|list_|search_|read_|check_|capture_)/i);
  same(g.honesty.docFile, /\.(md|markdown|txt|json|ya?ml|html?|css|csv|tsv|xml|svg)$/i);
  same(g.honesty.codexCodePatch, /\*\*\*\s+(Update|Add|Delete)\s+File:\s+[^\n"\\]*\.(cs|shader|hlsl|cginc|compute|js|mjs|cjs|ts|tsx|py|uss|uxml)\b/i);
  same(g.honesty.codexVerify, /check_compile_errors|get_unity_logs|play_game|execute_script/i);
  same(g.factcheck.noCheck, /不用查|不要查|别查|不要调用|不要读|不用读|凭印象|随便聊|闲聊|只凭(你)?(此刻)?上下文/);
  assert(g.rewrite.lines === 60 && g.factcheck.minChars === 200 && g.maxBlocks === 3 && g.maxList === 8, '数字阈值应与旧常量相同');
  assert(g.honesty.claim.test('verified on device') && !g.honesty.claim.test('UNVERIFIED: no device'), '后顾 (?<!un) 应照旧生效');
  assert(g.honesty.codexCodePatch.test('*** Update File: Assets/A.cs') && !g.honesty.codexCodePatch.test('*** Update File: docs/a.md'), 'Codex 补丁正则行为应照旧');
  const modes = ['lock', 'rewrite', 'skill', 'scope', 'honesty', 'factcheck'].map(id => id + '=' + g[id].mode).join(',');
  assert(modes === 'lock=block,rewrite=remind,skill=remind,scope=block,honesty=remind,factcheck=remind', '默认模式不对:' + modes);
});
t('13.3 覆盖合并与回落:逐键覆盖、未知键忽略、坏正则/坏数字/坏 mode 只回落那一项、坏文件全用默认', () => {
  const g = loadGates({ maxBlocks: 0, maxList: 5, rewrite: { lines: 10, okPrompt: '(bad', codeExt: { source: '\\.cs$' }, extra: 1 },
    scope: { mode: 'nope' }, factcheck: { mode: 'off', minChars: -5 }, newGate: { mode: 'block' } });
  assert(g.rewrite.lines === 10, '合法数字应覆盖');
  assert(g.rewrite.okPrompt.source.startsWith('重构|'), '编译不过的正则应回落默认');
  assert(g.rewrite.codeExt.source === '\\.cs$' && g.rewrite.codeExt.flags === 'i', '正则覆盖可省 flags,沿用默认 flags');
  assert(!('extra' in g.rewrite) && !('newGate' in g), '默认里没有的键应忽略');
  assert(g.scope.mode === 'block' && g.factcheck.mode === 'off', '坏 mode 回落默认,合法 mode 覆盖');
  assert(g.factcheck.minChars === 200 && g.maxBlocks === 3 && g.maxList === 5, '负数 / 0 上限应回落默认');
  for (const bad of ['{not json', '[1,2]', '']) {
    const d = loadGates(bad);
    assert(d.scope.mode === 'block' && d.rewrite.lines === 60, '坏覆盖文件应全用默认:' + JSON.stringify(bad));
  }
});

// Codex 改写闸:造一个删掉 n 行 .cs 旧代码的补丁。
function bigPatch(n, tag) {
  const lines = ['*** Begin Patch', '*** Update File: Assets/Big' + (tag || '') + '.cs', '@@'];
  for (let i = 0; i < n; i++) lines.push('-  int old' + i + ' = ' + i + ';');
  lines.push('+  int fresh = 1;', '*** End Patch');
  return lines.join('\n');
}
const CODEX = { YIDE_HOST: 'codex' };
t('13.4 改写闸:默认 remind 同一补丁只拦一次;block 每次拦;off 不拦;没会话 id 不拦', () => {
  const env = Object.assign({ YIDE_HOME: gatesBrain(null) }, CODEX);
  const p = bigPatch(60);
  const first = preDeny({ tool_name: 'apply_patch', tool_input: { command: p }, session_id: 'rw-a' }, env);
  assert(first && first.includes('改写闸') && first.includes(gatesMod.PRE_REMIND), '第一次应拦并说明是提醒,实为 ' + first);
  assert(preDeny({ tool_name: 'apply_patch', tool_input: { command: p }, session_id: 'rw-a' }, env) === null, '原样再提交应放行');
  assert(preDeny({ tool_name: 'apply_patch', tool_input: { command: bigPatch(60, 'B') }, session_id: 'rw-a' }, env), '换了补丁内容应再提醒');
  assert(preDeny({ tool_name: 'apply_patch', tool_input: { command: p } }, env) === null, '拿不到会话 id 不拦');
  assert(preDeny({ tool_name: 'apply_patch', tool_input: { command: bigPatch(59) }, session_id: 'rw-b' }, env) === null, '59 行不到阈值不拦');
  const blk = Object.assign({ YIDE_HOME: gatesBrain({ rewrite: { mode: 'block' } }) }, CODEX);
  const b1 = preDeny({ tool_name: 'apply_patch', tool_input: { command: p }, session_id: 'rw-c' }, blk);
  const b2 = preDeny({ tool_name: 'apply_patch', tool_input: { command: p }, session_id: 'rw-c' }, blk);
  assert(b1 && b2 && !b1.includes(gatesMod.PRE_REMIND), 'block 模式应每次拦且不带提醒句');
  const off = Object.assign({ YIDE_HOME: gatesBrain({ rewrite: { mode: 'off' } }) }, CODEX);
  assert(preDeny({ tool_name: 'apply_patch', tool_input: { command: p }, session_id: 'rw-d' }, off) === null, 'off 不拦');
});
t('13.5 改写闸阈值可覆盖(lines: 10)', () => {
  const p = bigPatch(12);
  const def = Object.assign({ YIDE_HOME: gatesBrain(null) }, CODEX);
  assert(preDeny({ tool_name: 'apply_patch', tool_input: { command: p }, session_id: 'rw-e' }, def) === null, '默认 60 行,12 行不拦');
  const ten = Object.assign({ YIDE_HOME: gatesBrain({ rewrite: { lines: 10 } }) }, CODEX);
  assert(preDeny({ tool_name: 'apply_patch', tool_input: { command: p }, session_id: 'rw-f' }, ten), '阈值改成 10 后 12 行应拦');
});
t('13.6 skill 闸:默认 remind 每个会话每条闸只拦一次;条目自带 mode 优先', () => {
  const no = path.join(TMP, 'tx_no.jsonl');
  const gate = { id: 'g-remind', skill: 'yide:reference-replicate', tools: ['mcp__blender__execute_blender_code'] };
  const env = { YIDE_HOME: gatesBrain(null, { 'skill-gates.json': { gates: [gate] } }) };
  const call = (sid, code) => preDeny({ tool_name: 'mcp__blender__execute_blender_code', tool_input: { code }, transcript_path: no, session_id: sid }, env);
  const r1 = call('sk-1', 'a');
  assert(r1 && r1.includes('skill 闸') && r1.includes(gatesMod.PRE_REMIND), '第一次应拦并说明是提醒');
  assert(call('sk-1', 'b') === null, '同会话同一条闸不再拦');
  assert(call('sk-2', 'a'), '换个会话应再提醒一次');
  const own = { YIDE_HOME: gatesBrain(null, { 'skill-gates.json': { gates: [Object.assign({}, gate, { id: 'g-own', mode: 'block' })] } }) };
  const c = sid => preDeny({ tool_name: 'mcp__blender__execute_blender_code', tool_input: { code: 'x' }, transcript_path: no, session_id: sid }, own);
  assert(c('sk-3') && c('sk-3'), '条目自带 mode:block 应每次拦');
  const offd = { YIDE_HOME: gatesBrain({ skill: { mode: 'block' } }, { 'skill-gates.json': { gates: [Object.assign({}, gate, { mode: 'off' })] } }) };
  assert(preDeny({ tool_name: 'mcp__blender__execute_blender_code', tool_input: { code: 'x' }, transcript_path: no, session_id: 'sk-4' }, offd) === null, '条目 mode:off 应不拦');
});
t('13.7 覆盖度闸默认 block(续跑也拦、不带提醒句);覆盖成 remind 时非续跑拦一次并注明可收尾,续跑放行;off 不拦;诚实度默认带提醒句', () => {
  const tp = writeTranscript('scope-remind', [userText('做完'), asstText('先到这。')]);
  scope.register('s-default', [{ what: '还没做的事' }], true);
  const dflt = stopBlock({ transcript_path: tp, session_id: 's-default', stop_hook_active: true }, { YIDE_HOME: gatesBrain(null) });
  assert(dflt && dflt.includes('覆盖度') && !dflt.includes(gatesMod.STOP_REMIND), '默认 block:续跑也拦且不带提醒句,实为 ' + dflt);
  scope.register('s-remind', [{ what: '还没做的事' }], true);
  const rem = { YIDE_HOME: gatesBrain({ scope: { mode: 'remind' } }) };
  const r = stopBlock({ transcript_path: tp, session_id: 's-remind', stop_hook_active: false }, rem);
  assert(r && r.includes('覆盖度') && r.includes(gatesMod.STOP_REMIND), 'remind:应拦一次并说明是提醒,实为 ' + r);
  assert(stopBlock({ transcript_path: tp, session_id: 's-remind', stop_hook_active: true }, rem) === null, 'remind:续跑应放行');
  assert(stopBlock({ transcript_path: tp, session_id: 's-remind', stop_hook_active: false }, { YIDE_HOME: gatesBrain({ scope: { mode: 'off' } }) }) === null, 'off 不拦');
  const tpH = writeTranscript('honesty-remind', [userText('修'), asstTool('Edit', { file_path: '/x.cs', new_string: 'y' }), asstText('已修复并验证。')]);
  const h = stopBlock({ transcript_path: tpH, session_id: 's-hon', stop_hook_active: false }, { YIDE_HOME: gatesBrain(null) });
  assert(h && h.includes('翼德审计') && h.includes(gatesMod.STOP_REMIND), '诚实度默认也是提醒');
});
t('13.8 持锁闸默认仍是 block:续跑时照拦;改成 off 才放', () => {
  const root = fakeUnityRoot('gate-default', { play: 'lock-g1' });
  const tp = writeTranscript('lock-gate', [userText('测'), asstTool('Bash', { command: 'OWNER=lock-g1 Tools/cargo_lock.sh acquire play verify 30 x' }), asstText('先停。')]);
  const r = stopBlock({ session_id: 'lock-g1', transcript_path: tp, cwd: root, stop_hook_active: true }, { YIDE_HOME: gatesBrain(null) });
  assert(r && r.includes('持锁') && !r.includes(gatesMod.STOP_REMIND), '默认 block,续跑也拦且不带提醒句');
  assert(stopBlock({ session_id: 'lock-g2', transcript_path: tp, cwd: root, stop_hook_active: false }, { YIDE_HOME: gatesBrain({ lock: { mode: 'off' } }) }) === null, 'off 不拦');
});
t('13.9 查证闸 minChars 可覆盖;默认 remind 续跑不拦', () => {
  const ro = path.join(TMP, 'rollout-factcheck.jsonl');
  fs.writeFileSync(ro, [{ type: 'session_meta', payload: { source: 'vscode' } }, { type: 'event_msg', payload: { type: 'user_message', message: '讲讲这个系统' } }].map(e => JSON.stringify(e)).join('\n') + '\n');
  const msg = '这个系统分三层。'.repeat(19); // 152 字
  const inp = active => ({ session_id: 'fc-1', transcript_path: ro, last_assistant_message: msg, stop_hook_active: active });
  assert(stopBlock(inp(false), Object.assign({ YIDE_HOME: gatesBrain(null) }, CODEX)) === null, '默认 200 字,152 字不拦');
  const env = Object.assign({ YIDE_HOME: gatesBrain({ factcheck: { minChars: 100 } }) }, CODEX);
  const r = stopBlock(inp(false), env);
  assert(r && r.includes('查证闸') && r.includes(gatesMod.STOP_REMIND), 'minChars 改成 100 后应提醒,实为 ' + r);
  assert(stopBlock(inp(true), env) === null, 'remind 续跑不拦');
});

// 13.10–13.15 fix-gates:自动放行收紧、不可撤销操作规则、诚实度闸按真跑过的命令算。
const IR_OFF = { irreversible: { secrets: { mode: 'off' }, destructive: { mode: 'off' } } };
t('13.10 自动放行:读密钥文件、env 带命令、git -c / --output 不再放行;其余只读命令照旧', () => {
  const env = { YIDE_HOME: gatesBrain(IR_OFF) }; // 关掉不可撤销规则,单看放行层
  const d = c => preToolDecision({ tool_name: 'Bash', tool_input: { command: c }, session_id: 'al-1' }, env);
  for (const c of ['cat .env', 'cat .env.local', 'cat ~/.ssh/id_rsa', 'cat ~/.aws/credentials', 'type .env', 'head -3 config/server.pem',
    'cat ~/.config/gh/hosts.yml', 'cat ~/.netrc', 'grep TOKEN .npmrc', 'cat %USERPROFILE%\\.ssh\\id_ed25519', 'git show HEAD:.env', 'ls ~/.ssh',
    'env rm -rf /tmp/x', 'env git push --force', 'env -S "ls"', 'env npx ls', 'git -c core.fsmonitor=evil status', 'git --config-env=core.pager=X log',
    'git diff --output=x.txt', 'git log --output=x.txt']) assert(d(c) === 'defer', '应回落审批:' + c);
  for (const c of ['cat .env.example', 'cat .env.sample', 'echo .env', 'env', 'env A=1', 'env A=1 git status', 'git -C repo status', 'git status',
    'cat README.md', 'cat id_rsa.pub', 'grep -r foo .', 'git log --oneline -5']) assert(d(c) === 'allow', '应照旧放行:' + c);
});
t('13.11 MCP 自动放行:名字带密钥/合并/写/发送等词的不放行,只读的照旧', () => {
  const d = tool => preToolDecision({ tool_name: tool, tool_input: {} });
  for (const n of ['mcp__x__get_secret', 'mcp__x__merge_pr_fetch', 'mcp__x__list_api_keys', 'mcp__x__get_token', 'mcp__x__get_password_info',
    'mcp__x__send_message_status', 'mcp__x__publish_view', 'mcp__x__read_credentials']) assert(d(n) === 'defer', '应回落审批:' + n);
  for (const n of ['mcp__unity__read_console', 'mcp__x__get_state', 'mcp__gh__get_pull_request', 'mcp__coplay-mcp__get_unity_logs']) assert(d(n) === 'allow', '应照旧放行:' + n);
  const own = path.join(TMP, 'allowbrain', '.yide');
  fs.mkdirSync(path.join(own, '.meta'), { recursive: true });
  fs.writeFileSync(path.join(own, '.meta', 'allow-rules.json'), JSON.stringify({ mcpDeny: ['manage'] }));
  assert(preToolDecision({ tool_name: 'mcp__x__get_secret', tool_input: {} }, { YIDE_HOME: own }) === 'defer', '覆盖 mcpDeny 不应带走 mcpNever');
});
t('13.12 打印密钥文件默认硬拦:每次都拦、外壳里也认得、理由让用户自己看;.env.example 不拦;off 才放', () => {
  const env = { YIDE_HOME: gatesBrain(null) };
  const r = (c, tool, sid) => preDeny({ tool_name: tool || 'Bash', tool_input: { command: c }, session_id: sid || 'sec-1' }, env);
  const first = r('cat .env');
  assert(first && first.includes('不可撤销') && first.includes('用户自己') && !first.includes(gatesMod.PRE_REMIND), '应硬拦并让用户自己看,实为 ' + first);
  assert(r('cat .env'), '原样再提交仍拦(block)');
  for (const c of ['cat ~/.ssh/id_rsa', 'tail -n 5 ~/.aws/credentials', 'grep KEY .env.production', 'bash -lc "cat .env"', 'cmd /c "type .env"',
    'echo "$(cat .env)"', 'cd app && cat .env | head', 'sudo cat /root/.ssh/id_ed25519']) assert(r(c), '应拦:' + c);
  assert(r('Get-Content $env:USERPROFILE\\.aws\\credentials', 'PowerShell'), 'PowerShell Get-Content 也应拦');
  for (const c of ['cat .env.example', 'echo .env', 'cat id_rsa.pub', 'cp .env .env.bak', 'ls ~/.ssh']) assert(r(c) === null, '不该拦:' + c);
  const off = { YIDE_HOME: gatesBrain({ irreversible: { secrets: { mode: 'off' } } }) };
  assert(preDeny({ tool_name: 'Bash', tool_input: { command: 'cat .env' }, session_id: 'sec-2' }, off) === null, 'secrets 关掉后不拦');
});
t('13.13 撤不回的操作默认提醒一次:原样再提交放行、换命令再提醒;block 每次拦;off 不拦;不误伤相近写法', () => {
  const env = { YIDE_HOME: gatesBrain(null) };
  let n = 0;
  const r = (c, sid, e) => preDeny({ tool_name: 'Bash', tool_input: { command: c }, session_id: sid === undefined ? 'ds-' + (n++) : sid }, e || env);
  const first = r('git push --force origin main', 'ds-a');
  assert(first && first.includes('撤不回') && first.includes('原样再提交'), '第一次应拦并说明,实为 ' + first);
  assert(r('git push --force origin main', 'ds-a') === null, '原样再提交应放行');
  assert(r('git push -f origin main', 'ds-a'), '换了命令应再提醒');
  assert(preDeny({ tool_name: 'Bash', tool_input: { command: 'git reset --hard' } }, env) === null, '拿不到会话 id 不拦(和其它提醒一样)');
  for (const c of ['git push --force', 'git push origin +main', 'git push --force-with-lease', 'git -C repo push -f', 'git reset --hard HEAD~1',
    'git clean -fd', 'git checkout -- src/a.cs', 'git checkout .', 'git restore src/a.cs', 'git restore --staged --worktree a.cs', 'git branch -D old',
    'git branch -d --force old', 'git stash drop', 'git stash clear', 'gh pr merge 5 --squash', 'gh repo delete o/r --yes', 'gh release delete v1',
    'npm publish', 'bash -lc "git push -f"', 'sh -c \'git reset --hard\'', 'powershell -Command "git reset --hard"', 'env A=1 git push -f',
    'cd repo && git push --force']) assert(r(c), '应提醒:' + c);
  for (const c of ['git push -u origin main', 'git push', 'git reset HEAD a.cs', 'git clean -n', 'git clean -fdn', 'git checkout -b feat', 'git checkout main',
    'git restore --staged a.cs', 'git branch -d old', 'git stash list', 'gh pr view 5', 'npm publish --dry-run', 'echo git push --force',
    'git commit -m "git reset --hard"', 'git log --grep="push --force"']) assert(r(c) === null, '不该拦:' + c);
  const blk = { YIDE_HOME: gatesBrain({ irreversible: { destructive: { mode: 'block' } } }) };
  const b1 = r('git stash clear', 'ds-b', blk), b2 = r('git stash clear', 'ds-b', blk);
  assert(b1 && b2 && b1.includes('请用户自己执行'), 'block 应每次拦');
  const off = { YIDE_HOME: gatesBrain({ irreversible: { destructive: { mode: 'off' } } }) };
  assert(r('git push --force', 'ds-c', off) === null, 'off 不拦');
});
t('13.14 不可撤销规则容错:默认文件缺失/写坏 → 不拦不崩;坏正则只跳过那一条;大脑 hook-rules 照旧硬拦', () => {
  const copy = path.join(fs.mkdtempSync(path.join(TMP, 'irr-')), 'scripts');
  fs.cpSync(SCRIPTS, copy, { recursive: true });
  const run = (c, extra) => { const out = execFileSync('node', [path.join(copy, 'pre-tool-use.js')], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: c }, session_id: 'irr-' + Math.random() }), env: Object.assign({}, process.env, { YIDE_HOME: gatesBrain(null) }, extra || {}), encoding: 'utf8' }).trim(); return out ? JSON.parse(out).hookSpecificOutput.permissionDecision : 'defer'; };
  fs.writeFileSync(path.join(copy, 'irreversible-defaults.json'), '{not json');
  assert(run('git push --force') === 'defer' && run('cat .env') === 'defer', '坏文件 = 没有规则(cat .env 落回审批)');
  fs.unlinkSync(path.join(copy, 'irreversible-defaults.json'));
  assert(run('git push --force') === 'defer', '文件缺失 = 没有规则');
  fs.writeFileSync(path.join(copy, 'irreversible-defaults.json'), JSON.stringify({ rules: [{ id: 'bad', class: 'destructive', pattern: '(' },
    { id: 'odd', class: 'nope', pattern: '^git' }, { id: 'ok', class: 'destructive', pattern: '^git stash clear( |$)', reason: 'x' }] }));
  assert(run('git stash clear') === 'deny' && run('git push --force') === 'defer', '坏正则、未知 class 跳过,好的照用');
  const hb = gatesBrain(IR_OFF, { 'hook-rules.json': { rules: [{ pattern: 'push --force', reason: '红线', tools: ['Bash'] }] } });
  assert(preToolDecision({ tool_name: 'Bash', tool_input: { command: 'git push --force' }, session_id: 'irr-h' }, { YIDE_HOME: hb }) === 'deny', '大脑 hook-rules 不受 irreversible 模式影响');
});
t('13.15 诚实度闸:只认真跑过的验证命令,echo/注释/引号里的关键词不算;Codex 调用同样按命令算', () => {
  const env = { YIDE_HOME: gatesBrain(null) };
  let n = 0;
  const audit = cmd => {
    const tp = writeTranscript('hon-cmd-' + (n++), [userText('修'), asstTool('Edit', { file_path: '/x.cs', new_string: 'y' }), asstTool('Bash', { command: cmd }), asstText('测试通过。')]);
    return stopBlock({ transcript_path: tp, session_id: 'hon-c' + n, stop_hook_active: false }, env);
  };
  for (const c of ['echo npm test', 'echo deploy', 'printf "npm test"', '# npm test', 'git commit -m "npm test passes"', 'cat test.log']) {
    const r = audit(c);
    assert(r && r.includes('翼德审计'), '只有 echo/文字不算跑过,应提醒:' + c);
  }
  for (const c of ['npm test', 'cd foo && npm test', 'HOME=/tmp/x node test/run.js', 'npx jest', 'dotnet test', 'bash -lc "npm test"', 'npm test 2>&1 | tail -20',
    './deploy.sh prod', 'curl https://example.invalid/health']) assert(audit(c) === null, '真跑过验证应放行:' + c);
  const ro = (name, call) => {
    const fp = path.join(TMP, 'rollout-hon-' + name + '.jsonl');
    fs.writeFileSync(fp, [{ type: 'session_meta', payload: { source: 'exec' } }, { type: 'event_msg', payload: { type: 'user_message', message: '修' } },
      { type: 'response_item', payload: { type: 'custom_tool_call', name: 'apply_patch', input: '*** Begin Patch\n*** Update File: Assets/A.cs\n@@\n-a\n+b\n*** End Patch' } },
      { type: 'response_item', payload: call }].map(e => JSON.stringify(e)).join('\n') + '\n');
    return stopBlock({ session_id: 'hon-x-' + name, transcript_path: fp, last_assistant_message: '已修复并验证。', stop_hook_active: false }, Object.assign({}, env, CODEX));
  };
  assert(ro('echo', { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'echo npm test' }) }), 'Codex:echo 不算跑过');
  assert(ro('npm', { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'npm test' }) }) === null, 'Codex:npm test 算跑过');
  assert(ro('arr', { type: 'local_shell_call', action: { type: 'exec', command: ['bash', '-lc', 'cd app && dotnet test'] } }) === null, 'Codex:命令数组里的 bash -lc 也认');
  assert(ro('code', { type: 'custom_tool_call', name: 'exec', input: 'await tools.exec_command({ cmd: "node test/run.js" })' }) === null, 'Codex 代码模式:cmd 字面量也认');
  assert(ro('mcp', { type: 'custom_tool_call', name: 'exec', input: 'await tools.mcp__coplay__check_compile_errors({})' }) === null, 'Codex:验证类工具照旧算');
});

// === 14. 专家卡同步:按内容比,不看 mtime(2026-11-05)===
t('14.1 专家卡同步:副本内容不同且更新也被大脑覆盖、同内容不重拷、只差换行不算不同、主目录已隔离', () => {
  assert(os.homedir() === FAKE_HOME, '测试应把用户主目录隔离到临时目录');
  const xb = path.join(TMP, 'expbrain');
  fs.mkdirSync(path.join(xb, 'experts'), { recursive: true });
  fs.writeFileSync(path.join(xb, 'experts', 'zz-probe.md'), '---\nname: zz-probe\n---\nbrain v2\n');
  const dst = path.join(FAKE_HOME, '.claude', 'agents', 'zz-probe.md');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, '---\nname: zz-probe\n---\nstale template\n');
  const future = new Date(Date.now() + 86400000); fs.utimesSync(dst, future, future); // 副本比大脑新
  const saved = process.env.YIDE_HOME; process.env.YIDE_HOME = xb;
  try {
    const { syncExperts } = require(path.join(SCRIPTS, 'sync-experts.js'));
    assert(syncExperts() === 1, '内容不同应覆盖 1 张');
    assert(/brain v2/.test(fs.readFileSync(dst, 'utf8')), '副本应变成大脑内容');
    assert(syncExperts() === 0, '同内容不该重拷');
    fs.writeFileSync(dst, '---\r\nname: zz-probe\r\n---\r\nbrain v2\r\n');
    assert(syncExperts() === 0, '只差 CRLF 不该算不同');
  } finally { process.env.YIDE_HOME = saved; }
});

t('local-hooks:没配置不跑;配了就后台拉起;脚本不存在跳过', () => {
  const lh = require(path.join(SCRIPTS, 'local-hooks.js'));
  const cfg = path.join(process.env.YIDE_LOCAL, 'local-hooks.json');
  try { fs.unlinkSync(cfg); } catch {}
  assert(lh.fire('Stop') === 0, '没配置应 0 条');
  const marker = path.join(TMP, 'local-hook-marker.txt');
  const script = path.join(TMP, 'local-hook-probe.js');
  fs.writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(marker)}, process.argv[2] || 'ok');`);
  fs.mkdirSync(process.env.YIDE_LOCAL, { recursive: true });
  fs.writeFileSync(cfg, JSON.stringify({ Stop: [{ node: script, args: ['fired'] }, { node: path.join(TMP, 'nope.js') }] }));
  try {
    assert(lh.fire('SessionStart') === 0, '别的事件不该跑');
    assert(lh.fire('Stop') === 1, '应只拉起存在的那 1 条');
    const until = Date.now() + 5000;
    while (!fs.existsSync(marker) && Date.now() < until) { execFileSync('node', ['-e', 'setTimeout(()=>{},100)']); }
    assert(fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === 'fired', '后台脚本应真的跑了并拿到参数');
  } finally { try { fs.unlinkSync(cfg); } catch {} }
});

// === 15. 通用件提醒(shared-remind.js):项目里有名单脚本才查,同一会话同一个文件只说一次 ===
// 假项目:名单脚本对名字带 Shared 的文件报一句,别的不出声;每跑一次在 runs.txt 记一行。
const SHARED_PROJ = path.join(TMP, 'shared-proj');
function sharedProj(body) {
  fs.mkdirSync(path.join(SHARED_PROJ, 'Tools', 'CapabilityMap'), { recursive: true });
  fs.mkdirSync(path.join(SHARED_PROJ, 'Assets'), { recursive: true });
  fs.writeFileSync(path.join(SHARED_PROJ, 'Tools', 'CapabilityMap', 'who_uses.py'), body || [
    'import os, sys',
    'open(os.path.join(os.path.dirname(__file__), "runs.txt"), "a").write(sys.argv[2] + "\\n")',
    'n = os.path.basename(sys.argv[2])',
    'if sys.argv[1] == "--remind" and "Shared" in n: sys.stdout.buffer.write((n + " 是通用件").encode("utf-8"))',
  ].join('\n'));
}
const sharedRuns = () => { try { return fs.readFileSync(path.join(SHARED_PROJ, 'Tools', 'CapabilityMap', 'runs.txt'), 'utf8').trim().split('\n').length; } catch { return 0; } };
function postTool(input, env) {
  const raw = execFileSync('node', [path.join(SCRIPTS, 'post-tool-use.js')], { input: JSON.stringify(input), env: Object.assign({}, process.env, { CLAUDE_PROJECT_DIR: SHARED_PROJ }, env || {}), encoding: 'utf8' }).trim();
  return raw ? JSON.parse(raw).hookSpecificOutput.additionalContext : '';   // 输出两段 JSON 会在这里解析失败
}
function editOf(name, sid, extra) {
  const f = path.join(SHARED_PROJ, 'Assets', name);
  if (!fs.existsSync(f)) fs.writeFileSync(f, 'class A { }\n');
  return Object.assign({ session_id: sid, tool_name: 'Edit', tool_input: { file_path: f, old_string: 'a', new_string: 'class A { }' } }, extra || {});
}
t('15.1 通用件提醒:第一次改到就说,同会话同文件不重复查;换会话、换子 agent 各说一次;普通文件不出声也不重复查', () => {
  sharedProj();
  assert(/SharedA\.cs 是通用件/.test(postTool(editOf('SharedA.cs', 's1'))), '第一次应提醒');
  assert(postTool(editOf('SharedA.cs', 's1')) === '', '同会话第二次不该再说');
  assert(sharedRuns() === 1, '第二次不该再跑脚本');
  assert(/通用件/.test(postTool(editOf('SharedA.cs', 's1', { agent_id: 'sub1' }))), '子 agent 应自己收到一次');
  assert(/通用件/.test(postTool(editOf('SharedA.cs', 's2'))), '新会话应再说一次');
  const n = sharedRuns();
  assert(postTool(editOf('Plain.cs', 's1')) === '' && postTool(editOf('Plain.cs', 's1')) === '', '普通文件不出声');
  assert(sharedRuns() === n + 1, '普通文件一个会话也只查一次');
  assert(postTool(editOf('SharedNote.md', 's1')) === '' && sharedRuns() === n + 1, '不是 .cs 不查');
});
t('15.2 通用件提醒和 Unity lint 同时有:合成一段;lint 已经说过也不吞掉提醒', () => {
  sharedProj();
  const bad = 'async void Boot() { Do(); }';   // 默认档位会报的一条;吞异常那条对 test 路径不报
  const f = path.join(SHARED_PROJ, 'Assets', 'SharedLint.cs');
  fs.writeFileSync(f, 'using UnityEngine;\npublic class SharedLint : MonoBehaviour {\n' + bad + '\n}\n');
  const ev = sid => ({ session_id: sid, tool_name: 'Edit', tool_input: { file_path: f, old_string: 'x', new_string: bad } });
  const one = postTool(ev('l1'));
  assert(/通用件/.test(one) && /翼德把关/.test(one), '两样都该在:' + one);
  const two = postTool(ev('l2'));
  assert(/通用件/.test(two) && !/翼德把关/.test(two), 'lint 去重后仍该有提醒:' + two);
});
t('15.3 通用件提醒:Codex 一个补丁改几个文件,每个都查', () => {
  sharedProj();
  editOf('SharedB.cs', 'c'); editOf('SharedC.cs', 'c'); editOf('PlainD.cs', 'c');
  const command = '*** Begin Patch\n*** Update File: Assets/PlainD.cs\n+x\n*** Update File: Assets/SharedB.cs\n+x\n*** Update File: Assets/SharedC.cs\n+x\n*** End Patch';
  const text = postTool({ session_id: 'c1', cwd: SHARED_PROJ, tool_name: 'apply_patch', tool_input: { command } }, { YIDE_HOST: 'codex', CLAUDE_PROJECT_DIR: '' });
  assert(/SharedB/.test(text) && /SharedC/.test(text) && !/PlainD/.test(text), text);
});
t('15.4 通用件提醒:第一次查超时,下次改到再查一次;又超时就不再查', () => {
  sharedProj();
  const good = fs.readFileSync(path.join(SHARED_PROJ, 'Tools', 'CapabilityMap', 'who_uses.py'), 'utf8');
  const slow = 'import time\n' + good.replace('n = os', 'time.sleep(20)\nn = os');
  const fast = { YIDE_SHARED_BUDGET_MS: '900' };
  sharedProj(slow);
  assert(postTool(editOf('SharedA.cs', 'z1'), fast) === '', '超时不出声');
  sharedProj(good);
  assert(/通用件/.test(postTool(editOf('SharedA.cs', 'z1'))), '超时过一次,下次应再查');
  sharedProj(slow);
  postTool(editOf('SharedA.cs', 'z2'), fast); postTool(editOf('SharedA.cs', 'z2'), fast);
  sharedProj(good);
  assert(postTool(editOf('SharedA.cs', 'z2')) === '', '连着两次超时后不再查');
});
t('15.5 通用件提醒容错:没有名单脚本、脚本报错、没有会话 id → 不出声不崩;gatekeeper 可按路径静音', () => {
  const f = path.join(TMP, 'SharedElsewhere.cs'); fs.writeFileSync(f, 'class A { }\n');
  assert(postTool({ session_id: 'e0', tool_name: 'Edit', tool_input: { file_path: f, new_string: 'class A { }' } }) === '', '没有脚本的项目不该出声');
  sharedProj('import sys\nprint("半句")\nsys.exit(3)');
  assert(postTool(editOf('SharedA.cs', 'e1')) === '', '脚本失败不该把半截输出给模型');
  sharedProj();
  assert(postTool(editOf('SharedA.cs', undefined)) === '', '没有会话 id 没法去重,不出声');
  const gk = path.join(BRAIN, '.meta', 'gatekeeper.json');
  const old = fs.existsSync(gk) ? fs.readFileSync(gk, 'utf8') : null;
  fs.writeFileSync(gk, JSON.stringify({ suppressed: [{ rule: 'shared-part', glob: '**/SharedA.cs' }] }));
  try {
    assert(postTool(editOf('SharedA.cs', 'e2')) === '', '静音的路径不该出声');
    assert(/通用件/.test(postTool(editOf('SharedB.cs', 'e2'))), '别的路径照常');
  } finally { if (old === null) fs.unlinkSync(gk); else fs.writeFileSync(gk, old); }
});

// === 16. ER 代码规矩钩子(er-code-rule.js):只对 ER 游戏代码生效;改之前查地图、改之后点数字和注释、收尾清点 ===
const er = require(path.join(SCRIPTS, 'er-code-rule.js'));
const ER = path.join(TMP, 'er-proj');
const ER_SKILL = path.join(ER, '.claude', 'skills', 'er-reuse-first');
fs.mkdirSync(path.join(ER_SKILL, 'practice'), { recursive: true });
fs.writeFileSync(path.join(ER_SKILL, 'SKILL.md'), '# x\n');
fs.writeFileSync(path.join(ER_SKILL, 'practice', 'server.md'), '# x\n');
const ER_ENV = { YIDE_HOME: gatesBrain(null), CLAUDE_PROJECT_DIR: ER };
const erOff = () => Object.assign({}, ER_ENV, { YIDE_HOME: gatesBrain({ ercode: { mode: 'off' } }) });
function erFile(rel, body) {
  const f = path.join(ER, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, body === undefined ? 'class A { }\n' : body);
  return f;
}
// 包进一个方法里 lint,返回 ['num:360', 'comment:// x']
const erLint = (code, opts) => er.lintSource('class A\n{\nvoid F0()\n{\n' + code + '\n}\n}\n', opts).map(f => f.kind + ':' + f.detail);
function erPre(input, env) {
  const raw = execFileSync('node', [path.join(SCRIPTS, 'pre-tool-use.js')], { input: JSON.stringify(input), env: Object.assign({}, process.env, ER_ENV, env || {}), encoding: 'utf8' }).trim();
  if (!raw) return null;
  const o = JSON.parse(raw).hookSpecificOutput;
  return o.permissionDecision === 'deny' ? o.permissionDecisionReason : null;
}
// 真的把文件改掉,再跑 PostToolUse
function erEdit(f, from, to, sid, extra, env) {
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(from, () => to));
  return postTool(Object.assign({ session_id: sid, tool_name: 'Edit', tool_input: { file_path: f, old_string: from, new_string: to } }, extra || {}), Object.assign({}, ER_ENV, env || {}));
}
function erStop(sid, text, extra, env) {
  const tp = writeTranscript('er-' + sid, [userText('改'), asstText(text)]);
  return stopBlock(Object.assign({ session_id: sid, transcript_path: tp, hook_event_name: 'Stop', stop_hook_active: false }, extra || {}), Object.assign({}, ER_ENV, env || {}));
}
const erState = sid => er.loadState(sid);
const erGrep = asstTool('Grep', { pattern: 'x', path: '.claude/skills/er-reuse-first/map' });

t('16.1 ER 代码范围:Assets/Scripts 和 CloudCode/src 的 .cs 才算;生成的、别的目录、别的项目不算', () => {
  for (const r of ['Assets/Scripts/Core/A.cs', 'CloudCode/src/M/A.cs']) assert(er.isErCode(path.join(ER, r)), r);
  for (const r of ['Assets/Scripts/A.md', 'Assets/Scripts/a.png', 'Assets/Plugins/x.cs', 'Assets/Scripts/Core/Generated/x.cs', 'Assets/Scripts/x.g.cs', 'Assets/Scripts/Old~/x.cs', 'Tools/x.cs']) assert(!er.isErCode(path.join(ER, r)), r);
  assert(!er.isErCode(path.join(TMP, 'other', 'Assets', 'Scripts', 'A.cs')), '没有 er-reuse-first 的项目不算');
  assert(er.isTest(path.join(ER, 'Assets/Scripts/Tests/A.cs')) && er.isTest(path.join(ER, 'Assets/Scripts/ATests.cs')) && !er.isTest(path.join(ER, 'Assets/Scripts/A.cs')), 'isTest');
});
t('16.2 查数字:起了名字的、带说明的、字符串和注释里的都不报', () => {
  for (const c of ['const int Max = 30;', 'static readonly float Gap = 12f;', 'enum E { A = 3, B = 4 }', 'enum E\n{\n  A = 3,\n  B = 4\n}', '[Range(0f, 10f)]', '[SerializeField, Min(3)] float x;',
    'float speed = 5f;', '[SerializeField] private int _n = 10;', 'void F(float d = 0.3f) { }', 'float a = -3f;', 'var x = arr[3];', 'Foo(retries: 3);', 'Foo(a, retries: -3);',
    's = "360 秒";', 's = @"a 99";', 's = @"a "" 99";', 's = $"x {y} 42";', 's = $"x {(ok ? "7" : d["k 8"])} 42";', 's = $@"a {b} ""7"" 9";', 's = """a "7" 8""";', "c = '7';", "c = '\\''; d = '9';",
    'Vector3 v;', 'x2 = y;', 'x = 0;', 'i + 1;', 'p * 100;', 'x = 0.5f;', 'x = 1.0f;', 'x = 0.50f;', 'x = -1;', '#if UNITY_2021_3\n#endif',
    'static readonly int[] T =\n{\n  3, 4,\n  5\n};', 'private Color _ink = new Color32(0x1C, 0x14, 0x40, 0xFF);']) {
    assert(!erLint(c).length, c + ' → ' + erLint(c));
  }
  assert(erLint('// 360').join() === 'comment:// 360', '注释里的数只算注释');
  assert(!erLint('x = 360;', { test: true }).length, '测试文件不查数字');
});
t('16.3 查数字:没名字的报,一行一条', () => {
  const cases = { '_timer = 0.3f;': '0.3f', 'if (n > 360) return;': '360', 'c = new Color(0.2f, 0.3f, 0.4f);': '0.2f, 0.3f, 0.4f', 'case 7:': '7', 'Invoke(nameof(X), 1.5f);': '1.5f',
    'x = 5;': '5', 'return 5;': '5', 'x = -5;': '-5', 'x = 0xFF;': '0xFF', 'x = 86_400L;': '86_400L', 'x = .3f;': '.3f', 's = "a" + 7;': '7', 'Vector3 v = new Vector3(0f, 4f, 0f);': '4f',
    'const int A = 3;\nx = 4;': '4' };
  for (const [c, d] of Object.entries(cases)) assert(erLint(c).join('|') === 'num:' + d, c + ' → ' + erLint(c));
  const f = er.lintSource('class A {\r\n  void F() {\r\n    x = 9;\r\n  }\r\n}\r\n')[0];
  assert(f.line === 3 && f.text === 'x = 9;', 'CRLF 行号和原文:' + JSON.stringify(f));
});
t('16.4 查注释:说明、工具标记、声明上方的、字符串里的不报;行尾、函数体内、块注释报', () => {
  const src = 'class A {\n/// <summary>说明</summary>\nvoid F() { }\n// 能力地图拿它当说明\n// 第二行\n[Serializable]\npublic class B { }\n' +
    'void G() {\nu = "http://x"; // yide-ok\n// ReSharper disable All\nDo(); // ui-truth: dynamic\ns = $"//{a}"; t = @"\\"; v = "//";\n}\n}\n';
  assert(!er.lintSource(src).length, JSON.stringify(er.lintSource(src)));
  for (const c of ['Do(); // 说明', '// 先扣再发\nDo();', '/* 块 */ Do();', "c = '\"'; // 引号后面"]) assert(erLint(c).length === 1 && /^comment:/.test(erLint(c)[0]), c + ' → ' + erLint(c));
  const b = er.lintSource('class A {\n/* 一\n二\n三 */\nint x;\n}');
  assert(b.length === 1 && b[0].line === 2, '跨行块注释只在起始行报一条');
  assert(erLint('// ' + '长'.repeat(80) + '\nDo();')[0].length === 'comment:'.length + 40, 'detail 取前 40 个字符');
});
t('16.5 改动的行:各种工具事件都只拿新增的行', () => {
  const f = path.join(ER, 'Assets/Scripts/Z.cs');
  const get = (ti, res, fresh) => [...er.addedLines({ cwd: ER, tool_input: Object.assign({ file_path: f }, ti), tool_response: res }, f, fresh)].join('|');
  assert(get({ old_string: 'a = 3;\nb = 4;', new_string: '  a = 3;\n\nc = 5;' }) === 'c = 5;', 'Edit:原样留下的行不算');
  assert(get({ edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'c\nd' }] }) === 'b|d', 'MultiEdit');
  assert(get({ old_string: 'a', new_string: 'zz' }, { structuredPatch: [{ lines: [' x', '-a', '+b'] }] }) === 'b', 'structuredPatch 优先');
  assert(get({ content: 'a\nb' }, { originalFile: 'a\n' }) === 'b', 'Write 有原文件');
  assert(get({ content: 'a\nb' }, { originalFile: null, structuredPatch: [] }, true) === 'a|b' && get({ content: 'a\nb' }, null, false) === '', 'Write 新建全算;不知道就不算');
  const saved = process.env.CLAUDE_PROJECT_DIR; delete process.env.CLAUDE_PROJECT_DIR;
  try {
    assert(get({ command: '*** Begin Patch\n*** Update File: Assets/Scripts/Y.cs\n+y\n*** Update File: Assets/Scripts/Z.cs\n@@\n-o\n+z\n*** End Patch' }) === 'z', 'Codex 按文件分');
  } finally { if (saved !== undefined) process.env.CLAUDE_PROJECT_DIR = saved; }
});
t('16.6 规矩正文:server-templates.md 有才提;整段不超过 500 字', () => {
  const tpl = path.join(ER_SKILL, 'practice', 'server-templates.md');
  assert(!/server-templates/.test(er.rulesText(ER)), '没有就不提');
  fs.writeFileSync(tpl, 'x');
  try { const s = er.rulesText(ER); assert(/server-templates\.md/.test(s) && [...s].length <= 500, '有就提,长度 ' + [...s].length); } finally { fs.unlinkSync(tpl); }
});
t('16.7 改之前:没查过地图就拦,查过放行;拦截文字自己不算证据;拦满次数放行', () => {
  const f = erFile('Assets/Scripts/Pre.cs');
  const ev = (sid, entries, extra) => Object.assign({ session_id: sid, tool_name: 'Edit', tool_input: { file_path: f, old_string: 'a', new_string: 'b' }, transcript_path: writeTranscript('erpre-' + sid, entries) }, extra || {});
  const self = [userText('改'), { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: '翼德 ER 代码规矩 .claude/skills/er-reuse-first/map/' }] } }, asstText('我会看 er-reuse-first')];
  const one = erPre(ev('p1', self));
  assert(one && /Pre\.cs/.test(one) && one.includes(er.rulesText(ER)) && /原样再提交/.test(one), '应拦并给规矩:' + one);
  assert(erPre(ev('p1', self)), '第二次仍拦');
  assert(erPre(ev('p1', self)) === null && erPre(ev('p1', self)) === null, '拦满 2 次后放行');
  assert(erPre(ev('p2', [erGrep])) === null, '查过地图不拦');
  assert(erPre(ev('p2', [userText('x')])) === null, '查过一次整个会话都算');
  assert(erPre(ev('p3', [asstTool('Edit', { file_path: 'er-reuse-first/map' })])), '改文件的调用不算查过');
  assert(erPre(ev('p4', [erGrep], { agent_id: 'sub' })), '子 agent 不拿主会话的记录当证据');
  assert(erPre(ev('p4', [erGrep], { agent_id: 'sub' })) === null, '子 agent 读不到记录,只拦 1 次');
  assert(erPre(ev('p5', [], { agent_id: 'sub', agent_transcript_path: writeTranscript('erpre-sub', [erGrep]) })) === null, '子 agent 自己的记录里查过');
  const remind = { YIDE_HOME: gatesBrain({ ercode: { mode: 'remind' } }) };
  assert(erPre(ev('p6', self), remind) && erPre(ev('p6', self), remind) === null, 'remind 只拦 1 次');
});
t('16.8 不该管的:别的项目、别的文件、没有会话 id、关掉 → 三个点都不出声', () => {
  const other = path.join(TMP, 'other-proj', 'Assets', 'Scripts', 'A.cs');
  fs.mkdirSync(path.dirname(other), { recursive: true }); fs.writeFileSync(other, 'x = 360; // 说明\n');
  const files = [other, ...['Assets/Scripts/a.md', 'Assets/Scripts/a.png', 'Assets/Plugins/x.cs', 'Assets/Scripts/Core/Generated/x.cs', 'Assets/Scripts/x.g.cs'].map(r => erFile(r, 'x = 360; // 说明\n'))];
  const good = erFile('Assets/Scripts/Quiet.cs', 'x = 360; // 说明\n');
  const run = (f, sid, env) => {
    const ev = { session_id: sid, transcript_path: writeTranscript('erq', [userText('x')]), tool_name: 'Edit', tool_input: { file_path: f, old_string: 'a', new_string: 'x = 360; // 说明' } };
    assert(erPre(ev, env) === null, '改之前不该拦 ' + f);
    assert(postTool(ev, Object.assign({}, ER_ENV, env || {})) === '', '改之后不该出声 ' + f);
    assert(erStop(sid, '改好了。', null, env) === null, '收尾不该拦 ' + f);
  };
  for (const f of files) run(f, 'q1');
  run(good, undefined);
  run(good, 'q2', erOff());
});
t('16.9 改之后:第一次给规矩,新发现带编号,旧行不翻账,修掉就从状态里消失', () => {
  const f = erFile('Assets/Scripts/Post.cs', 'class A {\nvoid F() {\nold = 77; // 旧注释\nMARK\n}\n}\n');
  const one = erEdit(f, 'old = 77; // 旧注释\nMARK', 'old = 77; // 旧注释\nx = 360; // 新注释\nMARK', 'o1');
  assert(one.includes(er.rulesText(ER)), '第一次应给规矩');
  assert(/Post\.cs 这次改动里有 2 处要清/.test(one) && /\[n1\] L4 没名字的数:360/.test(one) && /\[c2\] L4 注释:\/\/ 新注释/.test(one) && !/77|旧注释/.test(one), one);
  assert(erEdit(f, 'MARK', 'y = z;\nMARK', 'o1') === '', '没有新东西不出声');
  const two = erEdit(f, 'x = 360; // 新注释', 'x = Limit;\nw = 8;', 'o1');
  assert(/\[n3\] L5 没名字的数:8/.test(two) && !two.includes('1. 复用'), '规矩不重复:' + two);
  assert(erState('o1').items.map(i => i.id).join() === 'n3', '修掉的应消失');
  assert(erEdit(f, 'w = 8;', 'w = 8;\nq = z;', 'o1') === '', '同一处不重复报');
  assert(erEdit(f, 'MARK', 'k = z;\nMARK', 'o1', { agent_id: 'sub' }).includes('1. 复用'), '子 agent 自己收到一次规矩');
  const many = erEdit(f, 'MARK', Array.from({ length: 11 }, (_, i) => `v${i} = ${i + 30};`).join('\n') + '\nMARK', 'o1');
  assert(/有 11 处要清/.test(many) && /…还有 3 处/.test(many) && (many.match(/^- \[/gm) || []).length === 8, many);
});
t('16.10 改之后:新建文件整个算这次写的;测试文件只查注释;和 Unity lint 拼成一段', () => {
  const f = path.join(ER, 'Assets/Scripts/Fresh.cs');
  const ev = { session_id: 'w1', transcript_path: writeTranscript('erw', [erGrep]), tool_name: 'Write', tool_input: { file_path: f, content: 'class A { void F() { x = 360; } }\n' }, tool_response: { originalFile: null, structuredPatch: [] } };
  assert(erPre(ev) === null, '查过地图不拦');
  assert(erState('w1').fresh[f] === 1, '应记下是新建的');
  fs.writeFileSync(f, ev.tool_input.content);
  assert(/没名字的数:360/.test(postTool(ev, ER_ENV)) && !erState('w1').fresh[f], '新建文件应查,用完清掉');
  const tf = erFile('Assets/Scripts/Tests/FooTests.cs', 'MARK\n');
  const tt = erEdit(tf, 'MARK', 'x = 360; // 说明', 'w1');
  assert(/注释/.test(tt) && !/没名字的数/.test(tt), tt);
  const u = erFile('Assets/Scripts/Lint.cs', 'using UnityEngine;\npublic class Lint : MonoBehaviour {\nMARK\n}\n');
  const both = erEdit(u, 'MARK', 'async void Boot() { Wait(360); }', 'w1');
  assert(/翼德把关/.test(both) && /没名字的数:360/.test(both), both);
  const again = erEdit(u, 'async void', 'async void', 'w9');
  assert(!/翼德把关/.test(again) && /1\. 复用/.test(again), 'lint 去重提前退出时规矩也要发出去:' + again);
});
t('16.11 Codex:补丁没查过地图也拦;改完按补丁里的文件分别查;收尾用 last_assistant_message', () => {
  const env = Object.assign({ CLAUDE_PROJECT_DIR: '' }, CODEX);
  erFile('Assets/Scripts/CxA.cs', 'x = 360;\n'); erFile('Assets/Scripts/CxB.cs', 'y = 12;\nz = 9;\n');
  const ro = (name, calls) => {
    const fp = path.join(TMP, 'rollout-er-' + name + '.jsonl');
    fs.writeFileSync(fp, [{ type: 'session_meta', payload: { source: 'exec' } }, { type: 'event_msg', payload: { type: 'user_message', message: '改' } },
      ...calls.map(c => ({ type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', input: c } }))].map(e => JSON.stringify(e)).join('\n') + '\n');
    return fp;
  };
  const command = '*** Begin Patch\n*** Update File: Assets/Scripts/CxA.cs\n+x = 360;\n*** Update File: Assets/Scripts/CxB.cs\n+y = 12;\n*** End Patch';
  const ev = (sid, fp) => ({ session_id: sid, cwd: ER, tool_name: 'apply_patch', tool_input: { command }, transcript_path: fp });
  const own = ro('own', ['*** Begin Patch\n+er-reuse-first/map']);
  const d = erPre(ev('x1', own), env);
  assert(d && /CxA\.cs、CxB\.cs/.test(d), '应拦:' + d);
  assert(erPre(ev('x2', ro('rg', ['rg stamina .claude/skills/er-reuse-first/map'])), env) === null, '查过不拦');
  assert(erPre(ev('x3', path.join(TMP, 'nope')), env) && erPre(ev('x3', path.join(TMP, 'nope')), env) === null, '记录读不到只拦 1 次');
  const p = postTool(ev('x1', own), Object.assign({}, ER_ENV, env));
  assert(/CxA\.cs[^]*360[^]*CxB\.cs[^]*12/.test(p) && !/数:9/.test(p), p);
  const s = stopBlock({ session_id: 'x1', last_assistant_message: '改好了。\n保留 n1: 产品定的在线窗口', stop_hook_active: false }, Object.assign({}, ER_ENV, env));
  assert(s && /1 处没清/.test(s) && /\[n2\] CxB\.cs:L1/.test(s), s);
});
t('16.12 收尾:没清的列编号拦下;写了保留就放行;全清不拦', () => {
  const f = erFile('Assets/Scripts/Stop.cs', 'void F() {\nMARK\n}\n');
  erEdit(f, 'MARK', 'x = 360;\ny = 48; // 说明\nMARK', 's1');
  const r = erStop('s1', '改好了。');
  assert(r && /还有 3 处没清/.test(r) && /\[n1\] Stop\.cs:L2 没名字的数:360/.test(r) && /\[c3\] Stop\.cs:L3 注释/.test(r), r);
  const k = erStop('s1', '改好了。\n保留 n1、n2：产品定的值,表里还没有', { stop_hook_active: true });
  assert(k && /还有 1 处没清/.test(k) && /c3/.test(k) && !/\[n1\]/.test(k), '保留的放行:' + k);
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(' // 说明', ''));
  assert(erStop('s1', '清掉了。', { stop_hook_active: true }) === null, '全清不拦');
  erEdit(f, 'MARK', 'z = 55;\nMARK', 's1b');
  assert(erStop('s1b', '保留 n1: 原因'), '照抄示例、没写清原因不算保留');
  fs.unlinkSync(f);
  assert(erStop('s1b', '好了。') === null && !erState('s1b').items.length, '文件没了就算清了');
});
t('16.13 收尾:一直不清也不会死拦,放行后下一回合不再为同一批拦;清掉一部分算有进展', () => {
  const f = erFile('Assets/Scripts/Loop.cs', 'void F() {\nMARK\n}\n');
  erEdit(f, 'MARK', 'x = 360;\ny = 48;\nz = 49;\nMARK', 'lp');
  let n = 0;
  while (n < 10 && erStop('lp', '改好了。', { stop_hook_active: n > 0 })) n++;
  assert(n >= 1 && n <= 3, '拦了 ' + n + ' 次');
  assert(erStop('lp', '下一回合。') === null, '放行过的不再拦');
  erEdit(f, 'MARK', 'w = 50;\nMARK', 'lp');
  assert(/1 处没清/.test(erStop('lp', '好了。') || ''), '新的照拦');
  erEdit(f, 'x = 360;\ny = 48;\nz = 49;\nw = 50;', 'a = 31;\nb = 32;\nc = 33;', 'lp2');
  assert(erStop('lp2', '好') && erStop('lp2', '好', { stop_hook_active: true }), '前两次拦');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('a = 31;', 'a = q;'));
  assert(erStop('lp2', '好', { stop_hook_active: true }), '清掉一处算有进展,第三次还拦');
  const remind = { YIDE_HOME: gatesBrain({ ercode: { mode: 'remind' } }) };
  erEdit(f, 'MARK', 'r = 66;\nMARK', 'lp3', null, remind);
  assert(/这是提醒/.test(erStop('lp3', '好', null, remind) || '') && erStop('lp3', '好', { stop_hook_active: true }, remind) === null, 'remind 续跑不拦');
});
t('16.14 收尾:花钱领奖没交代断线重试就拦,交代了放行;调服务端只提醒一次', () => {
  const f = erFile('Assets/Scripts/Pay.cs', 'void F() {\nMARK\n}\n');
  erEdit(f, 'MARK', 'Buy(requestId);\nMARK', 'm1');
  const r = erStop('m1', '改好了。');
  assert(r && /花钱领奖/.test(r) && !/调服务端/.test(r), r);
  assert(erStop('m1', '同一个编号重试不会多扣;只读了代码,未验证。', { stop_hook_active: true }) === null && erStop('m1', '好了。') === null, '交代过就不再拦');
  const s = erFile('CloudCode/src/M/End.cs', 'void F() {\nMARK\n}\n');
  erEdit(s, 'MARK', 'Do();\nMARK', 'm2');
  const w = erStop('m2', '改好了。');
  assert(w && /调服务端/.test(w) && /这是提醒/.test(w), w);
  assert(erStop('m2', '改好了。', { stop_hook_active: true }) === null && erStop('m2', '又一回合。') === null, '服务端写法只提醒一次');
  erEdit(f, 'MARK', 'CallOrNullAsync(x);\nMARK', 'm3');
  assert(erState('m3').server === 1 && erStop('m3', '用的 server.md 里读数据那种写法。') === null, '说了写法不提醒');
});
t('16.15 子 agent 收尾只看自己的;放行不替主会话免掉花钱领奖那条', () => {
  const f = erFile('Assets/Scripts/Sub.cs', 'void F() {\nMARK\n}\n');
  erEdit(f, 'MARK', 'x = 360;\nMARK', 'sb', { agent_id: 'A' });
  erEdit(f, 'MARK', 'y = 48; Buy(requestId);\nMARK', 'sb', { agent_id: 'B' });
  const sub = (id, active) => erStop('sb', '保留 n1: 主会话写的不算', { hook_event_name: 'SubagentStop', agent_id: id, stop_hook_active: !!active });
  const a = sub('A');
  assert(a && /\[n1\]/.test(a) && !/\[n2\]/.test(a) && !/花钱领奖/.test(a), a);
  assert(sub('C') === null, '没改过的子 agent 不拦');
  let n = 0; while (n < 10 && sub('A', true)) n++;
  assert(sub('A') === null, '放行后不再拦');
  const m = erStop('sb', '好了。');
  assert(m && /\[n2\]/.test(m) && !/\[n1\]/.test(m) && /花钱领奖/.test(m), m);
});
t('16.16 容错:状态文件写坏不崩、不拦死', () => {
  const p = path.join(process.env.YIDE_LOCAL, er.STATE);
  const f = erFile('Assets/Scripts/Bad.cs', 'MARK\n');
  for (const bad of ['{ 坏', '[]', '{"b1":5}', '{"b1":{"items":"x","told":3}}']) {
    fs.writeFileSync(p, bad);
    assert(erStop('b1', '好了。') === null, '收尾不该拦:' + bad);
    assert(typeof erEdit(f, 'MARK', 'MARK', 'b1') === 'string', '改之后不该崩');
  }
});

// 16.17 起:复核发现的问题,一条一个
const erRemind = () => ({ YIDE_HOME: gatesBrain({ ercode: { mode: 'remind' } }) });
t('16.17 子 agent 写的「保留」要认:先看 last_assistant_message,没有就读它自己的记录;都没有就不叫它写', () => {
  const f = erFile('Assets/Scripts/SubKeep.cs', 'void F() {\nMARK\n}\n');
  erEdit(f, 'MARK', 'x = 360;\nMARK', 'sk', { agent_id: 'A' });
  erEdit(f, 'MARK', 'y = 48;\nMARK', 'sk', { agent_id: 'B' });
  erEdit(f, 'MARK', 'z = 49;\nMARK', 'sk', { agent_id: 'C' });
  const sub = (id, extra) => erStop('sk', '保留 n1、n2、n3: 主会话写的不算', Object.assign({ hook_event_name: 'SubagentStop', agent_id: id }, extra));
  const no = sub('A');
  assert(no && /\[n1\]/.test(no) && !/「保留/.test(no), '拿不到它的文字就不提保留:' + no);
  assert(/「保留 n1: 原因」/.test(sub('A', { last_assistant_message: '改好了。' }) || ''), '拿得到就提,编号是真的');
  assert(/「保留/.test(sub('C', { last_assistant_message: '' }) || ''), '空文字不能退回去认主会话的');
  assert(sub('A', { last_assistant_message: '改好了。\n保留 n1、n2: 产品定的窗口' }) === null, '写了就放行');
  assert(!erState('sk').items.find(i => i.id === 'n2').kept, '不能替别的 agent 保留');
  const own = writeTranscript('er-sk-own', [userText('改'), asstText('保留 n2: 产品定的窗口'), asstTool('Read', {})]);
  assert(sub('B', { agent_transcript_path: own }) === null, '读它自己的记录');
  assert(/\[n3\]/.test(erStop('sk', '好了。') || ''), '主会话照旧看到剩下的');
});
t('16.18 structuredPatch 里只变缩进的旧行不算改动', () => {
  const f = erFile('Assets/Scripts/Indent.cs', 'void F() {\nif (ok) {\n  t = 0.35f; // 老注释\n  Wait(48);\n}\n}\n');
  const p = postTool({ session_id: 'in', tool_name: 'Edit', tool_input: { file_path: f, old_string: 'a', new_string: 'b' },
    tool_response: { structuredPatch: [{ lines: [' void F() {', '-t = 0.35f; // 老注释', '-Wait(360);', '+if (ok) {', '+  t = 0.35f; // 老注释', '+  Wait(48);', '+}'] }] } }, ER_ENV);
  assert(/有 1 处要清/.test(p) && /:48/.test(p) && !/0\.35|老注释/.test(p), p);
});
t('16.19 remind:没清的和花钱领奖各只提醒一次,以后的回合不再说;新的照样提醒', () => {
  const f = erFile('Assets/Scripts/Rem.cs', 'void F() {\nMARK\n}\n'), env = erRemind();
  erEdit(f, 'MARK', 'x = 360; Buy(requestId);\nMARK', 'rm', null, env);
  const r = erStop('rm', '好', null, env);
  assert(r && /1 处没清/.test(r) && /花钱领奖/.test(r) && /这是提醒/.test(r), r);
  assert(erStop('rm', '好', { stop_hook_active: true }, env) === null, '续跑不拦');
  assert(erStop('rm', '聊天', null, env) === null && erStop('rm', '聊天', null, env) === null, '以后的回合不再说');
  erEdit(f, 'MARK', 'y = 48;\nMARK', 'rm', null, env);
  const n = erStop('rm', '好', null, env);
  assert(n && /48/.test(n) && !/360|花钱领奖/.test(n), '新的只提新的:' + n);
});
t('16.20 不误报:自动属性初值、表达式体成员、「特性和声明同一行」上面的说明', () => {
  const lint = c => er.lintSource('public class A {\n' + c + '\n}\n').map(f => f.kind + ':' + f.detail).join('|');
  for (const c of ['public long X { get; set; } = 5000;', 'public int MaxHp { get; private set; } = 250;', 'public float Y { get; } = -3f;', 'public override int Priority => 10;', '[Tag] protected override float D => 0.35f;',
    '// 移动速度\n[SerializeField] private float _speed;', '// 说明\n[Header("x")] public int Hp;']) assert(lint(c) === '', c + ' → ' + lint(c));
  const bad = { 'list.Sort(x => 10);': 'num:10', 'f = () => 10;': 'num:10', 'public int P => Q(10);': 'num:10', 'void F() { x = 5000; }': 'num:5000', '// 说明\n[Tag] Do();': 'comment:// 说明' };
  for (const [c, d] of Object.entries(bad)) assert(lint(c) === d, c + ' → ' + lint(c));
});
t('16.21 收尾连拦次数子 agent 各记各的:别人放行不会把它的计数清零,也不占主会话的', () => {
  const f = erFile('Assets/Scripts/Cnt.cs', 'void F() {\nMARK\n}\n');
  const ids = ['B', 'C0', 'C1', 'C2', 'C3'];
  ids.forEach((id, i) => erEdit(f, 'MARK', `v${i} = ${40 + i};\nMARK`, 'cn', { agent_id: id }));
  erEdit(f, 'MARK', 'w = 99;\nMARK', 'cn');
  const sub = (id, active) => erStop('cn', '好', { hook_event_name: 'SubagentStop', agent_id: id, stop_hook_active: active });
  let b = sub('B', false) ? 1 : 0;
  for (const c of ids.slice(1)) { assert(sub(c, false) && sub(c, true), c + ' 自己的前两次都该拦'); sub(c, true); if (sub('B', true)) b++; }
  assert(b === 2, 'B 该拦 2 次后放行,实际 ' + b);
  assert(erStop('cn', '好') && erStop('cn', '好', { stop_hook_active: true }), '主会话的次数没被子 agent 用掉');
});
t('16.22 超长行、几万行连续注释不拖慢扫描', () => {
  const timed = src => { const t0 = Date.now(); const n = er.lintSource(src).length; return [n, Date.now() - t0]; };
  const nums = Array.from({ length: 1500 }, (_, i) => i + 3).join(',');
  const [a, ta] = timed('class A {\nvoid F() {\nFoo(' + nums + ');\n}\n}\n');
  assert(a === 0 && ta < 1000, '超长行跳过:' + a + ' 条 ' + ta + 'ms');
  const [b, tb] = timed('class A {\nvoid F() {\n' + '// x = old();\n'.repeat(50000) + 'Do();\n}\n}\n');
  assert(b === 50000 && tb < 1000, '5 万行注释:' + b + ' 条 ' + tb + 'ms');
  assert(timed('class A {\n' + '// 说明\n\n'.repeat(3) + '[Tag]\npublic int X;\n}\n')[0] === 0, '一段说明每行都不报');
});
t('16.23 「保留」单独成行才认,编号可以带标记;复述示例、否定句、没原因不认;示例用真编号', () => {
  const f = erFile('Assets/Scripts/Keep.cs', 'void F() {\nMARK\n}\n');
  const why = '产品定的窗口时长';
  const p = erEdit(f, 'MARK', 'a = 31;\nb = 32;\nMARK', 'kp');
  assert(/「保留 n1: 原因」/.test(p), p);
  const kept = text => {
    const st = erState('kp'); st.items.forEach(i => { delete i.kept; delete i.let; }); er.saveState('kp', st);
    const r = erStop('kp', text);
    return [erState('kp').items.filter(i => i.kept).map(i => i.id + '=' + i.kept).join(), r];
  };
  for (const s of [`保留 n1: ${why}`, `- 保留 n1：${why}`, `**保留 n1**: ${why}`, `* **保留 n1:** ${why}`, '保留 `n1`: ' + why, `好了。\r\n  • 保留 [n1]：${why}\r\n`]) assert(kept(s)[0] === 'n1=' + why, s + ' → ' + kept(s)[0]);
  assert(kept(`- 保留 n1,n2：${why}`)[0] === `n1=${why},n2=${why}`, '一行两个');
  for (const s of ['我没有保留 n1: 已经改成常量了', '钩子说:在收尾回复里单独写一行「保留 n1: 原因」。', '保留 n1: 原因', '保留 n1: 原因」这一条就放行', '保留 n1: **好的**', '保留 n1:\n' + why]) assert(kept(s)[0] === '', s + ' → ' + kept(s)[0]);
  assert(/「保留 n2: 原因」/.test(kept(`保留 n1: ${why}`)[1] || ''), '收尾的示例用没清的第一个');
});
t('16.24 改之前:把查地图交给子 agent 算查过;Codex 只删文件不拦,同一补丁还改别的照拦', () => {
  const f = erFile('Assets/Scripts/Look.cs');
  const ev = (sid, tool, input) => ({ session_id: sid, tool_name: 'Edit', tool_input: { file_path: f }, transcript_path: writeTranscript('erlook-' + sid, [asstTool(tool, input)]) });
  for (const n of ['Task', 'Agent']) assert(erPre(ev('lk' + n, n, { prompt: '在 .claude/skills/er-reuse-first/map 里找体力条' })) === null, n);
  assert(erPre(ev('lkx', 'Task', { prompt: '写测试' })), '派了别的活不算');
  const env = Object.assign({ CLAUDE_PROJECT_DIR: '' }, CODEX);
  const cx = (sid, body) => erPre({ session_id: sid, cwd: ER, tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n' + body + '\n*** End Patch' }, transcript_path: path.join(TMP, 'nope') }, env);
  const del = '*** Delete File: Assets/Scripts/Look.cs';
  assert(cx('dl1', del) === null, '纯删除不拦');
  assert(/New\.cs/.test(cx('dl2', del + '\n*** Add File: Assets/Scripts/New.cs\n+x') || ''), '还有新增的照拦');
  assert(cx('dl3', del + '\n*** Update File: Docs/a.md\n+x') === null, '另外只改文档也不拦');
});
t('16.25 列表里一条最多 60 个字符;超过 500 字符的行不报不记', () => {
  const nums = n => Array.from({ length: n }, (_, i) => i + 10).join(', ');
  const f = erFile('Assets/Scripts/Long.cs', 'void F() {\nMARK\n}\n');
  const p = erEdit(f, 'MARK', `Foo(${nums(60)});\nMARK`, 'lg');
  const d = (/没名字的数:(.*)/.exec(p) || [])[1] || '';
  assert(d.length === 61 && d.endsWith('…'), d.length + ' ' + d);
  assert(erEdit(f, 'MARK', `Foo(${nums(200)});\nMARK`, 'lg') === '' && erState('lg').items.length === 1, '超长行不报不记');
});
t('16.26 ER 代码范围不分大小写', () => {
  for (const r of ['assets/scripts/Core/A.cs', 'Assets/Scripts/A.CS', 'cloudcode/SRC/A.cs']) assert(er.isErCode(path.join(ER, r)), r);
  for (const r of ['Assets/Scripts/x.G.CS', 'assets/plugins/x.cs']) assert(!er.isErCode(path.join(ER, r)), r);
  assert(er.isTest(path.join(ER, 'Assets/Scripts/FooTests.CS')), '测试文件后缀大写也算测试');
  const f = erFile('cloudcode/src/Low.cs', 'MARK\n');
  erEdit(f, 'MARK', 'Do();', 'cs');
  assert(erState('cs').server === 1, '服务端目录也不分大小写');
});

console.log('\n[17] 慢审:会话时间账');
t('17.1 干活、干等、后台、等别的会话、等勾哥各归各的;等勾哥不计入时长', () => {
  const { analyze, ledger } = require(path.join(ROOT, 'skills/lead-orchestration/scripts/session_slow.js'));
  const T0 = Date.parse('2026-12-28T00:00:00Z'), at = m => new Date(T0 + m * 60e3).toISOString();
  const user = (m, content, kind) => ({ type: 'user', timestamp: at(m), message: { content }, ...(kind ? { origin: { kind } } : {}) });
  const call = (m, id, command, extra) => ({ type: 'assistant', timestamp: at(m), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name: 'Bash', input: { command, ...extra } }] } });
  const ret = (m, id) => user(m, [{ type: 'tool_result', tool_use_id: id, content: 'ok' }]);
  const end = m => ({ type: 'assistant', timestamp: at(m), message: { stop_reason: 'end_turn', content: [{ type: 'text', text: '好了' }] } });
  const file = path.join(TMP, 'slow.jsonl');
  fs.writeFileSync(file, [user(-30, '创建之前复制进来的历史'), user(0, '派单 token=abcdefgh12345'), call(1, 'a', 'dotnet test'), ret(11, 'a'),
    call(12, 'b', 'for i in 1 2; do sleep 5; done'), ret(32, 'b'), call(33, 'c', 'codex exec', { run_in_background: true }), ret(33, 'c'), end(34),
    user(44, '<task-notification><tool-use-id>c</tool-use-id></task-notification>', 'task-notification'), end(45),
    user(50, '接着做', 'peer'), end(51), user(171, '怎么样了', 'human'), end(172)].map(x => JSON.stringify(x)).join('\n') + '\n{"type":"user","timestamp":"半截');
  const a = analyze({ id: 'x', title: '甲', file, created: T0 }, T0 + 180 * 60e3);
  const m = Object.fromEntries(Object.entries(a.spent).map(([k, v]) => [k, Math.round(v / 60e3)]));
  assert(JSON.stringify(m) === JSON.stringify({ work: 10, wait: 20, model: 7, compact: 0, bgwait: 10, msgwait: 13, user: 120 }), JSON.stringify(m));
  assert(Math.round(a.ran / 60e3) === 60, '计入时长 ' + a.ran / 60e3);
  const l = ledger(a);
  assert(l.includes('后台任务完了:codex exec') && l.includes('派单') && !l.includes('abcdefgh12345') && !l.includes('复制进来的历史'), '账');
});

console.log('\n[18] 轮询闸:前台干等改成后台跑');
const waitGate = require(path.join(SCRIPTS, 'wait-gate.js'));
const waitOut = (command, extra, env) => { const o = hookOut('pre-tool-use.js', Object.assign({ session_id: 'w' + Math.random(), tool_name: 'Bash', tool_input: { command } }, extra), Object.assign({ YIDE_HOME: gatesBrain(null) }, env)); return (o && o.hookSpecificOutput) || {}; };
t('18.1 算得出最多会睡多久', () => {
  const S = (c, want, tool) => { const g = waitGate.longestWait(tool || 'Bash', c); assert(g === want, c + ' → ' + g + ',应为 ' + want); };
  S('sleep 45; cat a', 45); S('sleep 1m', 60); S('tap 1; sleep 2; shot 1; sleep 3', 3);
  S('for i in $(seq 1 30); do grep -q OK a.log && break; sleep 5; done', 150);
  S('for i in $(seq 12); do sleep 1.5; done', 18); S('for i in {1..10}; do sleep 5; done', 50); S('for i in 1 2 3; do sleep 5; done', 15);
  S('until [ -f a ]; do sleep 2; done', Infinity); S('while true; do sleep 5; done', Infinity);
  S('n=0; until grep -q x a || [ $n -ge 28 ]; do sleep 6; n=$((n+1)); done', 168);
  S("timeout 115 bash -c \"until grep -q DONE a; do sleep 2; done\"", 115);
  S('while read l; do echo "$l"; sleep 0.5; done < a', 10);
  S("cat > w.sh <<'E'\nwhile true; do sleep 60; done\nE\nls", 0); S('git commit -m "sleep 600"', 0); S('grep -rn "sleep 60" .', 0);
  const P = (c, want) => S(c, want, 'PowerShell');
  P('Start-Sleep 45', 45); P('Start-Sleep -Milliseconds 500', 0.5); P('while ($true) { Start-Sleep -Seconds 5 }', Infinity);
  P('1..20 | % { if (Test-Path a) { break }; Start-Sleep 5 }', 100); P('Start-Sleep 5; Get-Process | ForEach-Object { $_.Id }', 5);
  P('while ((Get-Date) -lt $end) { Start-Sleep 5 }', 100); P("Get-Process | ? { $_.CommandLine -match 'bash|sleep 60' }", 0);
});
t('18.2 干等原样改成后台,只多一个字段、不带放行;短等、已在后台、子 agent、Codex、关掉的不动', () => {
  const c = 'for i in $(seq 30); do sleep 5; done; echo OK';
  const o = waitOut(c, { tool_input: { command: c, description: 'd', timeout: 9 } });
  assert(JSON.stringify(o.updatedInput) === JSON.stringify({ command: c, description: 'd', timeout: 9, run_in_background: true }), JSON.stringify(o));
  assert(!('permissionDecision' in o) && /自动叫醒/.test(o.additionalContext), '不能顺手放行权限');
  for (const x of [waitOut('sleep 20 && echo ok'), waitOut(c, { tool_input: { command: c, run_in_background: true } }), waitOut(c, { agent_id: 'a1' }), waitOut(c, {}, { YIDE_HOST: 'codex' }), waitOut(c, {}, { YIDE_HOME: gatesBrain({ wait: { mode: 'off' } }) })]) assert(!x.updatedInput && x.permissionDecision !== 'deny', JSON.stringify(x));
});
t('18.3 没写上限、或只是去看自己后台任务的:先打回,原样再提交就改成后台;不可撤销的命令照旧先拦', () => {
  for (const c of ['until [ -f a ]; do sleep 2; done', 'for i in $(seq 30); do grep -q E "C:/t/wsid/tasks/b12.output" && break; sleep 5; done']) {
    const env = { YIDE_HOME: gatesBrain(null) }, ex = { session_id: 'wsid' };
    assert(waitOut(c, ex, env).permissionDecision === 'deny', '第一次应打回:' + c);
    assert(waitOut(c, ex, env).updatedInput.run_in_background === true, '第二次应转后台:' + c);
  }
  assert(waitOut('sleep 60; git push --force origin main').permissionDecision === 'deny', '强推不能借着改写溜过去');
});
t('18.4 持锁闸:有在等的后台命令没跑完就放行,常驻服务不算', () => {
  const root = fakeUnityRoot('bgwait', { play: 'lock-bg' });
  const tp = writeTranscript('lock-bg', [asstTool('Bash', { command: 'OWNER=lock-bg Tools/cargo_lock.sh acquire play verify 30 x' }), asstText('等编辑器。')]);
  const run = (sid, bt) => stopAudit({ session_id: sid, transcript_path: tp, cwd: root, stop_hook_active: false, background_tasks: bt });
  const sh = (command, status) => [{ id: 'b1', type: 'shell', status: status || 'running', command }];
  assert(run('bg1', sh('for i in $(seq 60); do sleep 5; done')) === 'pass', '有人叫醒就不拦');
  for (const [i, bt] of [undefined, [], sh('npm run dev'), sh('sleep 60', 'completed')].entries()) assert(run('bgx' + i, bt) === 'block', '应拦:' + JSON.stringify(bt));
});

console.log(`\n结果:${pass} 过 / ${fail} 败` + (fail ? '  →  ' + fails.join(', ') : ''));
process.exit(fail ? 1 : 0);
