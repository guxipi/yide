#!/usr/bin/env node
// 翼德 UserPromptSubmit hook。你每发一句,翼德做两件事(都非阻断,合并成一次输出):
//   1) 会话健康度:纠正太多次 / 会话太长 → 一次性提醒重开会话(且承诺"重开不丢")。
//   2) 会话命名:标题按主要目标改成"<目标名>_<已就位底标>"(见 session-title.js)。
// 绝不阻断(exit 0);让勾哥"根本不用记"。仅 Node 内置模块。
'use strict';
const fs = require('fs');
const path = require('path');
const { sessionNudge } = require(path.join(__dirname, 'session-health.js'));
const sessionTitle = require(path.join(__dirname, 'session-title.js'));
const host = require(path.join(__dirname, 'host.js'));

function emit(text, title) {
  const out = { hookEventName: 'UserPromptSubmit' };
  if (text) out.additionalContext = text;
  // sessionTitle 是 Claude Code 专有字段,Codex 不认会判 hook 失败
  if (title && !host.isCodex()) out.sessionTitle = title;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: out }));
}

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const prompt = input.prompt || '';
  const sid = input.session_id || 'nosid';
  if (!prompt) process.exit(0);

  const parts = [];
  // 1) 会话健康度提醒(治最痛的"修6遍/上下文污染")
  try { const n = sessionNudge(input); if (n) parts.push(n); } catch {}
  // 2) 会话命名:首句粗取名字 + 提醒模型起正式名;模型起的名在下一句换上
  let title = null;
  if (!host.isCodex()) {
    try {
      const r = sessionTitle.onPrompt(sid, prompt);
      if (r) {
        title = r.title;
        // 2026-10-30 关过(当时认为首句粗取够用);勾哥 11-19:粗取的半句话不好读、同时管很多会话找不到 → 首句再让模型起「系统:具体事」
        if (r.ask) parts.push(sessionTitle.instruction(sid, path.join(__dirname, 'session-title.js')));
      }
    } catch {}
  }

  if (parts.length || title) emit(parts.join('\n\n'), title);
  process.exit(0);
} catch (e) { process.exit(0); }
