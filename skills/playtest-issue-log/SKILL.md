---
name: playtest-issue-log
description: 勾哥在真机上边玩边口述问题,总控会话全程录屏、回溯画面、标红框、定级排序,记进 Google Sheet 问题表,每条配一格能整格复制给修复会话的派单。触发 — 开录屏开始测、开测、我边玩边报、记 issue、记成 Bug、记成 Refine、发版测试、问题表、派单格、这条修完了更新表。
---

# 边玩边报:真机测试问题记录

勾哥拿真机玩,用语音一条消息报好几个问题;总控会话负责把每个问题变成表里的一行。修的会话只拿表里的「派单」一格,不读写表。2026-12-18 首发版测试跑通(一个下午 21 条)。

这个 skill 只记不修。试玩里你自己看到、他没报的问题,只在回复里列给他,不记表、不派人。

## 0 开工

1. **找工地**。当前这一轮测试的表、截图目录、测试机写在 ER vault 的记忆 `01 - 星际拓荒重构/07 - AI上下文/AI记忆/工作法/release-issue-sheet-worksite-20261218.md`。新开一轮测试(新版本)就复制那张表的三页结构(Refine / Bug / 定级标准),截图目录新建 `00 - 项目管理/版本release测试_<日期>/截图/`,并把新工地写回记忆。
2. **连表**。表在 Chrome 里开着,用 Claude in Chrome 读写(读 `chrome-browser` skill)。把 `scripts/sheet_helpers.js` 整段贴进 javascript_tool 执行一次,再 `__mkUpload()`。
3. **连机**。adb 只用 scrcpy 自带那份(和 Unity 自带的混用会互相重启服务)。`adb devices` 看到设备再往下。
4. **开整局录屏和日志**,两条都放后台跑,记下开录时刻(文件名里带):

```bash
scrcpy.exe --serial <序列号> --no-window --no-audio --no-power-on --max-size=1280 --max-fps=30 --video-bit-rate=4M --record=<本机目录>/session_<HHMMSS>.mkv
adb -s <序列号> logcat -v threadtime -T 1 Unity:V AndroidRuntime:E CRASH:E DEBUG:E libc:F '*:S' > <本机目录>/logcat_<HHMMSS>.txt
```

   - 约 0.5 MB/秒。原片和整份日志放本机盘(太大不进网盘),切出来的图和片段才进 vault。
   - 正在写的 mkv 也能读,ffmpeg 会报一句 `File ended prematurely`,不影响。
   - 手机和电脑时钟一致:录屏里的位置 = 报问题的时刻 − 开录时刻。
   - 后台任务一失败(拔线、没电)就查 `adb devices`:连着就开新的一段,没连就告诉勾哥从几点起没有录屏,让他先用手机截图(电源键加音量下)做记号。

## 1 每来一条消息

勾哥发消息时多半已经点过去了,当前画面不是他说的那一屏。所以每条都这样走:

1. **先截当前屏**:`adb exec-out screencap -p > now.png`。有时正好还在那一屏。
2. **录屏里往回找**。先粗扫再细扫,每次只读一张拼图:

```bash
# 粗扫:最近几分钟,每 2~4 秒一格,格上烧时间码
ffmpeg -copyts -ss <起点秒> -i session.mkv -vf "fps=1/3,scale=150:-1,drawtext=fontfile='C\:/Windows/Fonts/arialbd.ttf':text='%{pts\:hms}':x=2:y=2:fontsize=14:fontcolor=yellow:box=1:boxcolor=black@0.8,tile=20x2" -frames:v 1 scan.jpg
# 细扫:一闪而过的东西用 fps=4 扫那几秒
# 取帧:ffmpeg -ss <秒> -i session.mkv -frames:v 1 frame.png
```

3. **拆条**。一句话里一个问题一行。他说「算了」「先不 track」的不记。他问「为什么」「怎么办」「是不是没有」的,先去工程里查了回答,不确定要不要记就在回复末尾问一句。
4. **分页**。坏了、错了、闪、抖、卡、报错进 `Bug`;能用但不好看、不清楚、体验差进 `Refine`。
5. **定级和排序**。他没说就自己按「定级标准」页判 P0 / P1 / P2(P0 = 这一版必修)。排序看四样:多少人碰到、多久碰到一次、看起来多伤、修起来多贵。新条目插进现有顺序,同一回合把整列「排序」重写。名次只写在「排序」列,备注和派单里不写(每来一条都会变)。他改过的判断记进「定级标准」页最下面。
6. **标图**。本机没有 PIL,用 ffmpeg:

```bash
ffmpeg -i 原图.png -vf "drawbox=x=..:y=..:w=..:h=..:color=red@1:t=5" -q:v 2 <ID>_<说明>_标注.jpg
ffmpeg -i 标注.jpg -vf "crop=<宽>:<高>:0:<y>,scale=1192:-2:flags=lanczos" -q:v 3 <ID>_格子.jpg   # 进格子的小图,围着红框裁一条
ffmpeg -ss <秒> -t <时长> -i session.mkv -c:v libx264 -crf 24 -preset veryfast -an <ID>_<说明>_片段.mp4   # 动的问题配片段
```

   画完把几张格子图拼一张自己看一眼,核红框真的框住了。动态问题(延迟、抖动、转场)一定配片段。
7. **查线索**。按屏幕上的英文字去工程里 grep(字符串和文件名两种都搜),读到的写成事实,猜的标「推测,没验证」,没查的写「没查」。
   - 「一直在抖」这类可以量:对那一条区域做逐帧差值,和不抖的页面对比。

```bash
ffmpeg -ss <秒> -t 6 -i session.mkv -vf "crop=<宽>:<高>:0:<y>,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-" -f null - 2>/dev/null | grep YAVG
```

8. **写表**(第 2 节),**回读核对**(`__readback`),然后才回话。

来消息的间隔里他还在继续报:先把手上这批写完,再接下一条,每批结束都回读。隔一阵没说话时给他一句在干什么。

## 2 写表

两页列相同:A ID · B 状态 · C 优先级 · D 排序 · E 系统 · F 问题(Bug 页叫现象) · G 截图 · H 期望效果(Bug 页叫复现步骤) · I 修后截图 · J 派单 · K 备注。数据从第 3 行起,ID 已预填。

```js
window.__gid = '<页签 gid>';
if (await __okT('B9', 'Refine')) __paste(__tbl([['待处理', 'P1', '4', '基地', '一句话问题']]));   // B:F
if (await __okT('H9', 'Refine')) __paste(__tbl([['期望']]));                                      // H
if (await __okT('J9', 'Refine')) __paste(__tbl([[派单, '定级: P1。理由']]));                       // J:K
```

- 每次写之前过 `__okT`:格子选中、人在对的页签。`__sel` 不会切页签,切页签要真点页签按钮。
- 放图:`file_upload`(单独一次调用,绝对路径)→ `window.__files=[...document.querySelector('#__up').files]` → `await __imgAtT(i,'G9','Refine')` 返回坐标 → 真鼠标点那个坐标 → 等 3 秒 → 下一张。
- 贴完文字格式会丢,整批写完重设一次:B:I 和 K 设 Wrap,J 设 Clip(派单很长,不让它撑高行),全部垂直居中。走工具栏的下拉按钮,先截图确认坐标。
- 一个 batch 里的坐标按上一张截图算;菜单位置会随行数变,以 `__imgAtT` 返回的为准。

## 3 派单格

勾哥只复制这一格给修的会话,所以这一格要自带全部上下文,不写表的 URL(写了它会去读表),路径全给绝对路径:

```
任务: 修下面这一条首发版测试问题。这一格就是全部信息,不用找也不用读写问题表。工程: <工程绝对路径> (<分支>)
[B-03 · Bug · P1 · 系统] 一句话现象
包: <包的提交和日期> · 机: <机型,分辨率>
复现: 步骤(Refine 写「怎么到」)
期望: 应该怎样。勾哥没说具体改法就写明没说、先出方案给他看
线索: 脚本路径和行号;推测标明没验证;没查的写没查
Claude 看到的(不是勾哥原话,仅供参考): 录屏里的观察(可省)
图: <标注图绝对路径> · 片段: <绝对路径> · 日志: <绝对路径>
验收: 怎么算修好
原话: 「勾哥当时说的话,一字不改」
做完在你自己的会话里回勾哥一行: ID | commit | 改了哪些文件 | 怎么验的(不用读写表格)
```

两条明显同因或同一处的,在备注里写「建议同一个会话」,仍然各占一行。

修的会话回的那一行由勾哥贴回总控,总控更新状态、修后截图和备注。

## 4 回话

- 最上面放一个能点 Run 的 powershell 块直接开表。
- 每页一张小表:排序、ID、级别、一句话问题。说清新条目把谁挤下去了。
- 他问的问题逐条答,事实和推测分开说。
- 单列「没做到的」:没确认的证据、缺的素材、没记的条目。
- 还等他定的事只在末尾问一个。

## 5 坑

- 录屏是 596x1280,游戏是 1080x2316:红框坐标按你取帧的那张图算,别混。Development 包左下角有红字控制台盖着,那一块的字看不清就在派单里写明。
- ffmpeg `drawtext` 不给 `fontfile` 会报 Fontconfig 错。
- Bash 里 `cd` 之后带通配符的 `rm` 会被拦;扫描用的临时图每次放新的带时间戳目录。
- 表格页 javascript_tool 的返回值:含 `=`、`&` 或 base64 会被整段拦掉;长文本一次只回一千字左右。
- 测试机没电或拔线时两个后台任务都会退出,第一段文件是完整的;重开时文件名用新的时刻,别覆盖。
- 声音没录:scrcpy 默认音源会让手机静音,所以用了 `--no-audio`。要听音效问题让勾哥描述,或另想办法。
