# LoRA Roulette for ComfyUI

**中文** | [English](#english)

> **固定 LoRA + 随机 LoRA 的行式加载器。** LoRA 合集越堆越多、每次只想从"流萤那 30 个"里随机抽两个？
> 这个插件把「必定连接」和「按关键词随机抽」放在同一个节点里，一行一个规则。
>
> 主力节点：⚡ **Power LoRA Loader（行式）**。

![节点预览](docs/node.png)

---

## 特性

- **一行一条规则**：`📄 固定` 行永远加载；`🎲 随机` 行每次按查询词抽 1~N 个。
- **抽卡范围**：随机行点 `📁` 打开选择器，**文件夹和具体 LoRA 都能勾**，可多选、可搜索。
  只勾文件夹 = 整个文件夹（含子目录）里随便抽；只勾几个文件 = 只在这几个里抽；两者叠加。
  范围之外还能再用查询词筛一层（`Krea2-角色` + `原神`）。
- **互斥加载**：固定行占用的 LoRA 随机行绝不会再抽到；随机行之间也互不重复。候选不够时是**少抽 / 跳过**（info 里给 ⚠ 警告），不会把同一个 LoRA 打两遍补丁把权重翻倍。
- **实时命中数**：随机行右边会显示 `≈N`（当前条件下能抽几个，已扣掉固定行占用的）、`⚠0`（一个都没命中，八成写错了）、`→N`（上一轮抽到几个）。改一个字就重新算，不用跑一次才知道查错了。
- **锁定本轮**：抽到满意的一组，点 `🎲` 徽章 →「🔒 锁定本轮结果」，随机行原地变成对应的固定行，下次跑就是这几个。
- **长按拖动排序**：按住任意一行约 0.34 秒就能上下拖动换位置（按钮上也能按），顺序会随工作流保存。
- **模糊查询**：文件名 + 合集目录名一起匹配；支持 `流萤|卡提希娅` 多关键词、中文、**拼音**（`liuying` 也能中）、模糊子序列。装了 `pypinyin` 才有拼音，不装也能用。
- **多选添加**：`＋ 添加 LoRA` 打开可拖动的浮窗，搜索 + 复选框，Ctrl 点选 / Shift 范围选，一次加一批。
- **随机总开关**：关掉后只走固定行，等于普通 LoRA 加载器；开着就是「必定 + 随机」。
- **可复现**：`seed` + 行数据决定结果。`⟳ 换一批` 就是 seed+1，想复现某次出图把 seed 固定即可。
- **跨行去重**：同一次执行里，多行随机尽量不撞同一个文件（候选不够时才会重复）。
- **权重顺手**：`◀ 0.80 ▶` 点一下 ±0.1（按住 Shift ±0.01），也能直接输数字。
- **触发词自动注入**：角色 LoRA 的触发词从 safetensors 里读出来，提交时自动拼到正向提示词最前面 —— **不用接线、不用改提示词**。随机行抽中哪个就注入哪个，读不到的词绝不瞎猜。

## 安装

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/ADBLKWRM/Power-LoRA-Loader.git ComfyUI-LoRARoulette
```

Gitee 镜像（国内快）：

```bash
git clone https://gitee.com/adblk/comfy-ui-lo-raroulette.git ComfyUI-LoRARoulette
```

或用 ComfyUI Manager 搜 `LoRA Roulette`，或直接下载 zip 解压到 `ComfyUI/custom_nodes/ComfyUI-LoRARoulette/`。

```bash
# 可选，但有它才有拼音搜索
pip install pypinyin
```

装完重启 ComfyUI（新增节点 + 前端模块必须重启，只刷新页面不够）。

## 节点

| 节点 | 用途 |
|---|---|
| ⚡ **Power LoRA Loader（行式）** | 主力节点。固定行 + 随机行混排，行式 UI，可多选添加 |
| 🎲 随机LoRA加载器（按合集抽） | 老式纯控件版：选一个合集目录，每次从里面抽 1 个 |
| 🔍 随机LoRA·候选预览 | 只输出候选数量/名单，接在随机节点后面看得见"能抽到谁" |
| 🧱 多LoRA堆叠加载器（6槽） | 6 个原生下拉槽，权重 0 = 关闭 |

## Power LoRA Loader 用法

```
◉ 全部                                  🎲 随机 ON  ⟳ 换一批
● 📄  Krea2-风格/Krea2_Cc-MJ-影视柔光.safetensors ◀ 0.85 ▶ ✕
● 🎲 📁1 [（留空=抽整个目录）        ] [1-3] →2 ◀ 0.90 ▶ ✕
● 🎲 📁  [原神 角色                  ] [2]   ≈18 ◀ 0.80 ▶ ✕
＋ 添加 LoRA                                        ＋ 查询行
```

![抽卡范围](docs/scope.png)

- **行首圆点**：这一行是否参与加载。
- **📄 / 🎲 徽章**：点开菜单切换「固定文件 / 文本查询 / 删除此行」；有上轮结果时多一项「🔒 锁定本轮结果」。
- **固定行**：点文件名换一个 LoRA（单选浮窗）。
- **随机行**：中间就是输入框，直接敲查询词。
  - `流萤|卡提希娅` → 命中任一关键词的都进池子
  - `[1-3]` = 每次在 1~3 个之间随机；填 `2` = 固定抽 2 个
  - `→2` = 上一轮实际抽到 2 个，鼠标停上去看是哪两个
  - `≈18` = 当前条件下池子里有 18 个（固定行已经用掉的会剔掉，所以它和实际抽卡池一致）；`⚠0` = 一个都没命中
  - **`📁` 范围按钮**：点开可以勾文件夹（含子目录）也可以勾单个 LoRA，选中后显示 `📁N`（N = 目录数 + 文件数）。此时查询词可以留空 = 范围内全部进池子，也可以填关键词进一步筛
  - 随机行不会抽到固定行已经加载的 LoRA，也不会和别的随机行重复；候选被抽完时这一行本轮跳过（不报错）
- **拖动排序**：**长按**任意一行约 0.34 秒（出现淡紫高亮），即可上下拖动；虚线槽表示会插到哪里，松手生效。整行都能按（输入框和 ✕ 除外）。
- **◀ ▶**：权重 ±0.1（Shift ±0.01）。
- **🎲 随机 ON/OFF**：总开关。OFF 时所有随机行跳过并变暗，只剩固定行。
- **⟳ 换一批**：seed +1，重新抽。

### 查询词怎么匹配

对每个 LoRA 的「相对路径」（含目录）做三级匹配，命中即入池，按匹配质量排序：

1. 原文子串（`流萤`、`Krea2-角色`）
2. 拼音子串（`liuying`、`krea2-juese`），需装 `pypinyin`
3. 模糊子序列（`ly`、`卡希` 这种散字）

多个关键词用 `| , ， ; 空格` 分隔；「排除词」里的词命中的会被剔掉（比如填 `cos服`）。

## 触发词自动注入

很多角色 LoRA（尤其是一张图训出来的 cos 服 LoRA）**不加触发词几乎不出效果**：
权重调低没反应，调高就把训练图整个复现出来。这类 LoRA 的 metadata 里都写着触发词，
以前只能自己打开文件查、再手打进提示词 —— 随机行抽中哪个根本没法提前知道。

现在**不用接线，也不用改提示词**：提交任务时，扩展会自动把本轮真正加载的 LoRA
的触发词拼到正向提示词最前面。

```
模型实际收到的：
  JXPF_cos, cosplay costume, full body photo of a woman standing, ...
  └─ 自动注入 ─┘
```

### 它是怎么做到的

ComfyUI 的提示词在 `CLIPTextEncode` 就编码完了，而它跟 LoRA 节点之间没有任何连线，
所以「等 LoRA 节点执行完再改提示词」是来不及的。扩展改在**提交那一刻**（`/prompt` 入库之前）：

1. 先按 seed 把随机行**预抽**好，结果写回本次提交的数据
2. 读这些文件的触发词
3. 往正向文本编码节点前面插一个 `⚡ 触发词注入` 节点
4. LoRA 节点执行时直接用预抽结果，不再重摇

所以「注入的触发词」和「真正加载的 LoRA」一定是同一批，不会错位。
这些改动**只存在于这一次提交**，不会写进你的工作流文件。

### 读不到就不注入

触发词从 safetensors 头里读，支持这几种写法：

| 来源 | 例子 |
|---|---|
| `trigger_word` | `FJ-krea2-...-富江.safetensors` → `FJ` |
| `ss_tag_frequency`（目录名带序号） | `1_JXPF_cos` → `JXPF_cos` |
| `modelspec.trigger_phrase` / `ss_trigger_words` / `activation_text` | 原样取 |

**什么都读不到就什么都不加**（比如 `Krea2_Cc-MJ-影视柔光.safetensors` 这种风格 LoRA）。
宁可这轮没有触发词，也不会从文件名硬猜一个词塞进画面。

有触发词的行，文件名前面会显示一个 `⚡`，鼠标停上去能看到具体是什么词。

### 手动控制某一行

在 `lora_data` 的行里加 `trigger` 字段：

```json
{"on": true, "mode": "fixed", "lora": "xxx.safetensors", "strength": 0.85, "trigger": "MyTag"}
{"on": true, "mode": "fixed", "lora": "xxx.safetensors", "strength": 0.85, "trigger": ""}
```

- 不写这个字段 = 自动读
- 写 `""` = 这一行**不注入**（`clean()` 和「锁定本轮结果」都会原样保留这个空串）
- 写别的字符串 = 用你写的

### 已知边界

- 只对 **Power LoRA Loader（行式）** 生效，三个老节点不注入
- 同一个文本编码节点同时被采样器的 positive 和 negative 引用时（正负条件相同），
  仍然会注入 —— 不注入的话正向也没词了。这种接法本身 CFG 就是失效的
- 只注入「正向链」上的文本编码节点；只出现在 negative 链上的节点不会被动
- 重启后可以访问 `/ak_loraroulette/status` 确认 `hook_registered` 是 `true`

## 数据存在哪

所有行都存在节点的一个隐藏参数 `lora_data`（JSON 字符串）里，随工作流保存：

```json
[
  {"on": true, "mode": "fixed",  "lora": "Krea2-风格/xxx.safetensors", "strength": 0.85},
  {"on": true, "mode": "random", "query": "流萤|卡提希娅", "count": "1-3",
   "exclude": "cos服", "strength": 0.9},
  {"on": true, "mode": "random", "query": "", "count": "1", "strength": 0.8,
   "dirs": ["Krea2-角色", "Anima-角色"],
   "files": ["Krea2-风格/某个特定.safetensors"]}
]
```

- `dirs`：相对 `models/loras` 的目录（含子目录）
- `files`：精确到文件的相对路径
- 两者可同时给，取**并集**；都不给 = 不限范围（此时必须填 `query`）

想用脚本批量生成工作流时直接拼这个字段就行，前端会在打开时按它重建界面。

## 常见问题

**装了没反应 / 节点还是旧样子**
新增节点或改了 `web/` 下的 JS 都要**重启 ComfyUI**；只按 F5 刷新页面不会重新加载扩展模块。

**换了一批但出来的图一模一样**
`seed` 没变 + 工作流命中缓存。点 `⟳ 换一批` 会把 seed +1；或者直接改节点上的 seed。

**拼音搜不到**
`pip install pypinyin`（在 ComfyUI 用的那个 python 环境里装）。

**LoRA 太多，列表加载慢**
列表一次最多渲染 500/600 项，输入关键词会即时过滤；上千个也不是问题。

**新下载的 LoRA 选不到**
前端会请求 `GET /api/ak_loraroulette/loras` 拿实时清单，正常情况下直接就能选到。
如果仍看不到，说明后端没更新到 1.2+（或路由注册失败），刷新页面 / 重启即可。

**粘贴节点报 `invalid_format ... aux_id ... github-user/repo-name`**
前端给节点打的来源标记 `aux_id` 必须是 `用户/仓库` 格式。旧版本在仓库信息缺失时会盖上非法值，
导致保存/粘贴工作流时报 zod 校验错。本仓库已带正确的 GitHub 仓库映射（`pyproject.toml` 的
`Repository` + git remote），**更新后重启 ComfyUI，把画布上的旧节点删掉重新添加**即可；
已存坏的旧工作流把 `properties.aux_id` 改成 `ADBLKWRM/Power-LoRA-Loader` 或删掉该字段。

## 开发

`web/` 下另外两个文件是开发用的，不影响使用：

- `web/preview2.html` — 面板的本地预览，`python -m http.server 8899`（在 `web/` 目录里起）后访问。
- `web/_selftest.html` — 交互自测，浏览器打开看结果，81 条断言（长按拖动、按钮上拖拽、范围抽卡、浮窗层级与级联关闭、脏路径归一化、命中数、锁定本轮、列表滚动位置等）。

前端拆成两块：`panel_ui.js` 是纯 DOM 面板（不依赖 ComfyUI），`power_lora.js` 只做胶水（注册节点、隐藏原生控件、读写 `lora_data`）。

## License

MIT

---

# English

> A compact row-based LoRA loader: pin the LoRAs you always use, and let the rest be
> drawn at random from a fuzzy text query. Main node: **Power LoRA Loader (row-based)**.

## Features

- **One rule per row**: `📄 fixed` rows always load; `🎲 random` rows draw 1–N LoRAs per run from a query.
- **Draw scope**: click `📁` on a random row to open the picker — **both folders and individual LoRAs are selectable**, multi-select, searchable.
  Folders only = draw from the whole folder (incl. subfolders); files only = draw from those; combine both.
  You can further filter with query keywords on top of the scope (`Krea2-Characters` + `Genshin`).
- **Mutually exclusive loading**: a LoRA used by a fixed row is never drawn by random rows; random rows never repeat each other. When candidates run out the row draws fewer / skips (⚠ warning in info) — the same LoRA is never patched twice (no doubled weights).
- **Live hit count**: random rows show `≈N` (candidates available under the current condition, fixed rows excluded), `⚠0` (nothing matched — likely a typo), `→N` (how many were drawn last run). Recalculated on every keystroke.
- **Lock this round**: happy with a drawn set? `🎲` badge → "🔒 Lock this round" turns the random row into the corresponding fixed rows; next run uses exactly those.
- **Long-press drag reorder**: hold any row ~0.34 s to drag it up/down (buttons work too); the order is saved with the workflow.
- **Fuzzy query**: matches file name + collection directory; supports multi-keyword `A|B`, Chinese, **pinyin** (`liuying` hits `流萤`), and fuzzy subsequence. Pinyin needs `pypinyin`; everything else works without it.
- **Multi-select add**: `+ Add LoRA` opens a draggable panel with search + checkboxes, Ctrl/Shift selection, add a batch at once.
- **Random master switch**: OFF = plain LoRA loader (fixed rows only); ON = fixed + random.
- **Reproducible**: `seed` + row data decide the result. `⟳ Redraw` = seed+1; fix the seed to reproduce a run.
- **Cross-row dedup**: within one execution, random rows avoid the same file (unless candidates run out).
- **Handy weights**: `◀ 0.80 ▶` ±0.1 per click (Shift ±0.01), or type a number.
- **Trigger-word auto-injection**: trigger words are read from safetensors metadata and prepended to the positive prompt at submit time — **no wiring, no prompt editing**. Whatever the random rows drew is what gets injected; nothing is guessed when unreadable.

## Install

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/ADBLKWRM/Power-LoRA-Loader.git ComfyUI-LoRARoulette
```

Gitee mirror (faster in China):

```bash
git clone https://gitee.com/adblk/comfy-ui-lo-raroulette.git ComfyUI-LoRARoulette
```

Or search `LoRA Roulette` in ComfyUI Manager, or download the zip into `ComfyUI/custom_nodes/ComfyUI-LoRARoulette/`.

```bash
# Optional, but required for pinyin search
pip install pypinyin
```

Restart ComfyUI after installing (new nodes + frontend modules need a restart; F5 is not enough).

## Nodes

| Node | Purpose |
|---|---|
| ⚡ **Power LoRA Loader (row-based)** | Main node. Fixed + random rows in one row-based UI, multi-select add |
| 🎲 Random LoRA Loader (by collection) | Legacy widget version: pick one collection folder, draw 1 per run |
| 🔍 Random LoRA · Candidate Preview | Prints candidate count/list only; shows "who can be drawn" downstream |
| 🧱 Multi-LoRA Stack Loader (6 slots) | 6 native dropdown slots, weight 0 = off |

## Usage (Power LoRA Loader)

- **Leading dot**: whether the row participates in loading.
- **📄 /  badge**: menu to switch Fixed file / Text query / Delete row; "🔒 Lock this round" appears when there is a last-round result.
- **Fixed row**: click the file name to swap the LoRA (single-select panel).
- **Random row**: type the query.
  - `A|B` → any keyword hit joins the pool
  - `[1-3]` = draw 1–3 randomly; `2` = draw exactly 2
  - `→2` = 2 were drawn last run (hover to see which)
  - `≈18` = 18 candidates under current condition (fixed-row usage excluded); `⚠0` = nothing matched
  - **`📁` scope button**: pick folders (incl. subfolders) and/or single LoRAs; shows `📁N`. Query may stay empty (= whole scope) or filter further.
  - Random rows never draw fixed-row LoRAs and never repeat across rows; exhausted rows skip silently.
- **Drag reorder**: **long-press** ~0.34 s (violet highlight) then drag; a dashed slot shows the insert position.
- **◀ ▶**: weight ±0.1 (Shift ±0.01).
- **🎲 ON/OFF**: master switch for random rows.
- **⟳ Redraw**: seed +1.

### Query matching

Three-tier matching on each LoRA's relative path (dirs included), best match first:

1. Literal substring (`Genshin`, collection names)
2. Pinyin substring (`liuying`, needs `pypinyin`)
3. Fuzzy subsequence (scattered characters)

Keywords separated by `| , ; space`; "exclude" words remove hits (e.g. `cos服`).

## Trigger-word auto-injection

Character LoRAs (especially cosplay costumes trained on one character) barely work without their trigger word. Previously you had to open the file, find the word, and type it by hand — impossible to predict for random rows. Now the extension, at **submit time**, prepends the trigger words of the LoRAs actually loaded this run:

1. Pre-draw random rows by seed, write the result into this submit's data
2. Read trigger words from those files
3. Insert a `⚡ Trigger Inject` node before the positive text-encode node
4. The LoRA node executes with the pre-drawn result (no re-roll)

So injected words and loaded LoRAs always match. These changes live only in that one submit — never written into your workflow file.

Trigger words are read from safetensors headers (`trigger_word`, `ss_tag_frequency`, `modelspec.trigger_phrase`, `ss_trigger_words`, `activation_text`). **If nothing is readable, nothing is injected** — never guessed from the file name. Rows with trigger words show `⚡` before the file name (hover to see it).

Manual control per row via the `trigger` field in `lora_data`: missing = auto; `""` = never inject; string = use it.

Boundaries: only the Power LoRA Loader injects; shared positive/negative encode nodes still get injected (CFG is already broken in that wiring); only positive-chain nodes are touched; check `/ak_loraroulette/status` → `hook_registered: true` after restart.

## Data format

All rows live in the hidden widget `lora_data` (a JSON string), saved with the workflow:

```json
[
  {"on": true, "mode": "fixed",  "lora": "Krea2-Style/xxx.safetensors", "strength": 0.85},
  {"on": true, "mode": "random", "query": "A|B", "count": "1-3",
   "exclude": "cos", "strength": 0.9},
  {"on": true, "mode": "random", "query": "", "count": "1", "strength": 0.8,
   "dirs": ["Characters"],
   "files": ["Style/specific.safetensors"]}
]
```

`dirs` (relative to `models/loras`, incl. subfolders) and `files` (exact paths) combine as a union; neither = unrestricted (then `query` is required). Generate this field directly when scripting workflows; the UI rebuilds from it on load.

## FAQ

**Installed but nothing changed** — restart ComfyUI; F5 does not reload frontend modules.

**Redraw produced the same image** — seed unchanged + cache. Click `⟳ Redraw` (seed+1) or edit the seed.

**Pinyin search empty** — `pip install pypinyin` in the python environment ComfyUI uses.

**Huge collections slow** — the list renders ≤600 items at a time with live filtering; thousands are fine.

**Newly downloaded LoRA not selectable** — the frontend fetches `GET /api/ak_loraroulette/loras`; if missing, update/restart.

**Paste fails with `invalid_format ... aux_id ... github-user/repo-name`** — the frontend stamps each node with a `用户/仓库` source id; older metadata gaps produced an invalid value that fails the workflow zod schema on save/paste. This repo now carries a proper GitHub mapping (`pyproject.toml` `Repository` + git remote). **After updating, restart ComfyUI and delete + re-add the old node**; in old saved workflows, set `properties.aux_id` to `ADBLKWRM/Power-LoRA-Loader` or remove the field.

## Development

- `web/preview2.html` — local preview (`python -m http.server 8899` inside `web/`).
- `web/_selftest.html` — 81-assertion interaction self-test (drag, scope drawing, panel layering, path normalization, hit counts, locking, scroll retention, …).

The frontend is split: `panel_ui.js` is a pure DOM panel (no ComfyUI deps), `power_lora.js` is glue only (register nodes, hide native widgets, read/write `lora_data`).

## License

MIT