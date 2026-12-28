# 工具和坑

走完一屏(选屏到交评审页)约三小时。下面每条都是真踩到、改过才通的做法。

## 拍现状图(第 0 步)

- `unity command capture game_view` 必须带 `--width 1080 --height 2340`(不带出的是 1280×720 横图),存工程外用 `--result-only` 取内联 base64 自己落盘(`--save_path` 会落进 `Assets/`),写法见 `playmode-verify-iterate` 第〇步截图那行。另一条路是 eval `UnityEngine.ScreenCapture.CaptureScreenshot("<本地临时目录>/x.png")`,下一帧才写盘,循环等文件出现再读。
- 不要直接拍进 Google Drive 下的 vault:同步程序会锁住刚写的文件(EBUSY)。先拍到 scratchpad,最后统一拷进 `<屏>_redo/shots_now/`。
- `job wait` 的比较符是 `equals / notEquals / greaterThan / lessThan / contains / changed`。写成 `gt` 会立刻报错返回,看起来像等过了,其实没等。拿它当延时用:`{"member":"UnityEngine.Time.frameCount","op":"greaterThan","value":99999999}` 加 `--timeout 秒数`。
- 拍图前占 Play 锁:`OWNER=<会话名> bash Tools/cargo_lock.sh acquire play <phase> <分钟> "<说明>"`,拍完 `editor.playmode stop` 再 `release play`。别人拿着锁就后台 until 循环等文件消失,不抢。
- 底栏、按钮这类 UI 用 eval 找到 Button 后 `onClick.Invoke()`,和玩家点击走同一条路径。`simulate_pointer` 点不到自己读 `Mouse.current` 的 3D 点选,改用反射调用控制器的点选方法(例:星图 `StarSystemViewController.HandleTap(Vector2 屏幕坐标)`),坐标用 `Camera.main.WorldToScreenPoint` 算。
- 新手引导会挡住点选,这本身是盲测素材,要拍下来;后面的状态再中止引导(例:星图 `Meta.StarSystem.Guide.StarMapGuideDirector.Instance.Abort("…")`)。
- 要一张没有 HUD 的干净场景底:把所有 `Canvas.enabled` 关掉(只关根 Canvas 不够,子 Canvas 还会画),等一帧再拍。同一帧把场景标记的屏幕坐标和 DTO 字段导成 JSON,新稿就按真位置、真数据摆名牌;真数据常会暴露现状的问题(比如可操作的对象和不可操作的显示得一样)。

## 出图(第 2 步)

- 功能图标走 codex:`er-shop-mkt/scripts/run_codex.sh <工作目录> <名字> 5`,参考图喂资源图标,不拿 tab 图标当参考(`er-icon-gen`;codex 最多带 5 张)。prompt 要求 3×3 网格、纯白底、每个图标有闭合的粗墨紫描边,一行一个图标、每行 3 个方向。
- 切图:`scripts/cut_grid.py <网格图> <输出目录> 名1,…,名9`。从每格边缘往里漫填白色,描边能护住图标里的白;输出 160px 透明 webp。切完拼到墨紫底上看一遍有没有白边。

## 物品贴纸和品阶门(第 0、2 步)

- **真值表每次重新生成**,品阶会改,旧表不能接着用:`node scripts/rarity_truth.js <Extraction 工程根> <屏>_redo/rarity_map.json <屏>_redo/rarity_truth.json`。`rarity_map.json` 是「稿里的 data-ic 名 → GameContentCatalog 的 Id」,格式见脚本文件头;它还会打印每件现行图标的路径,稿里用的不是那张就是旧图。读一遍约一分钟。
- **画物品只用这一个写法**(1080 设计像素;`EDGE` 六色和检查脚本里的一致,`tier` 从真值表取,没有品阶传 `null`):

```html
<style>
/* 八个方向叠,切边才是圆角;只叠上下左右四向会描成方角。偏移取整像素,不然两边粗细不一 */
.stk{position:relative;--a:round(var(--w)*.414,1px);--b:round(var(--w)*.293,1px);--na:calc(var(--a)*-1);--nb:calc(var(--b)*-1);
  filter:drop-shadow(var(--a) 0 0 var(--e)) drop-shadow(var(--na) 0 0 var(--e)) drop-shadow(0 var(--a) 0 var(--e)) drop-shadow(0 var(--na) 0 var(--e)) 
    drop-shadow(var(--b) var(--b) 0 var(--e)) drop-shadow(var(--nb) var(--nb) 0 var(--e)) drop-shadow(var(--b) var(--nb) 0 var(--e)) drop-shadow(var(--nb) var(--b) 0 var(--e)) 
    drop-shadow(0 0 1px #1C1440) drop-shadow(9px 12px 0 rgba(28,20,64,.42))}
.stk i{display:block;width:100%;height:100%;background:center/contain no-repeat}
</style>
<script>
const EDGE={common:'#C9D6E6',uncommon:'#4CC26B',rare:'#3B8BEA',epic:'#9A3CF5',legendary:'#FC6520',mythic:'#E5333D'};
const item=(ic,tier,size,url)=>`<div class="stk" data-ic="${ic}" style="--e:${EDGE[tier]||'#FFF'};--w:${Math.min(12,size*.06)}px;width:${size}px;height:${size}px"><i style="background-image:url(${url})"></i></div>`;
</script>
```

- 不是物品的贴纸(人物立绘、纸片)写 `data-noitem="人物"`,不写会被当成漏标。
- **跑门**:`node scripts/check_rarity.js <稿.html> <屏>_redo/rarity_truth.json --state "#shot&st=default" --state "#shot&st=full"`,每个有物品的状态写一个 `--state`,后缀按这份稿自己的写法。退出码 0 才算过。一件都没核到也算不过;这屏确实没有物品才加 `--no-items`。
- `--allow "<选择器>"` 只给勾哥批过的品阶色面用,会打印出来;不许拿它放行物品底板。
- 脚本查 CSS 画的底板、边框、光晕;画进位图或 canvas 的查不到,看图时自己查。
- 样例:vault `013 美术/UI_CARGO/mock/reward_stage_zzz_redo/领奖界面_总稿C10_20261219.html`,30 件物品的切边全对。结算页 12-26 到 12-28 三版是反例。

## 可点击稿和截新稿状态(第 2、3 步)

- 单文件体积有上限(现行口径「流程」一节)。图片压成 webp 用 `content:url(data:…)` 嵌一次,只嵌用到的类;整屏大底图约 720 宽、q60 左右就够(三十几 KB);方向板里没选中的图标放进评审页,不放可点击稿。
- 给稿子加 hash 驱动:`#shot&st=<状态>&a=<data-act 或选择器>,…`,shot 模式下隐藏页面控件、去掉圆角和过渡动画,按顺序触发点击,间隔约 650ms。
- 用 Chrome 无头逐状态截图:`chrome --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=3 --window-size=360,780 --virtual-time-budget=5000 --screenshot=<路径> "file:///…html#shot&…"`。无头 Chrome 的最小窗口比 360 宽,shot 模式里 body 要靠左对齐,不能居中。
- 无头的虚拟时间里 `requestAnimationFrame` 会晚到,把已经关掉的卡又打开。打开动画用可取消的 `setTimeout`,关闭时一并清掉。
- 拍动效中间帧:hash 里加 `&freeze=<毫秒>`,触发完出入场或切页后执行 `document.getAnimations().forEach(a => { a.pause(); a.currentTime = 毫秒; })`,把 CSS animation / transition 定在那一刻再截(取 80、160、240、400ms 这几档够看出错帧和叠透)。只对 CSS 动画和 Web Animations 有效,`setTimeout` 逐步改样式的动画定不住,稿里的出入场和切页尽量用 CSS 写。transition 要等样式改完下一帧才出现在 `getAnimations()` 里,所以定格放在触发后的下一个 `requestAnimationFrame`。(2026-12-03 无头 Chrome 实测:400ms 线性动画定在 200ms,位移和透明度都正好一半。)
- `scripts/contact_sheet.py` 把所有状态拼成一张总览,自测时一次看完;疑点再按原分辨率裁出来看(缩略图会骗人,总览里发暗的状态裁出来可能是对的)。
- 内置浏览器打不开 scratchpad 里的本地文件(只给静态快照、页面工具不能用);拷进 vault 再打开,JS 能跑。

## 三路评审和合成

- 玩家 persona 用便宜模型,和设计师一起六个同时派,第二轮用 SendMessage 续同一个 agent,让它对比前后。派单写死「只读这些图,不看别的文件」。
- 合成时每加一条 persona 要的信息,先查这屏的设计文档红线;撞红线的只能列进待拍板,不能当成已定。
- 演示数据从实机导出的 JSON 里挑,挑之前看清字段(阵营、关系、状态),挑错了 persona 会看出来。
