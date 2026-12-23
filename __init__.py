"""
LoRA Roulette — ComfyUI 固定 + 随机 LoRA 加载器

节点：
    AK_RandomLoraLoader   🎲 随机LoRA加载器（按合集抽）
    AK_LoraCandidateInfo  🔍 随机LoRA·候选预览
    AK_MultiLoraLoader    🧱 多LoRA堆叠加载器（6槽，原生下拉）
    AK_PowerLoraLoader    ⚡ Power LoRA Loader（行式 UI，固定行 + 随机行）

许可：MIT
"""

__version__ = "1.4.2"

import os
import re
import json
import struct
import random
from functools import lru_cache

import folder_paths
import comfy.sd
import comfy.utils


ALL_LABEL = "★ 全部（递归所有合集）"
EMPTY_LABEL = "（未发现任何 LoRA）"
NONE_LABEL = "⛔ 无（None）"


# ----------------------------------------------------------------------------
# 路径 / 候选集工具
# ----------------------------------------------------------------------------

def _to_slash(p: str) -> str:
    return p.replace("\\", "/")


def _to_native(p: str) -> str:
    return p.replace("/", os.sep)


def _safe_lora_path(rel):
    r"""
    folder_paths.get_full_path("loras", ...) 的安全包装，失败返回 None。

    Windows 下 UNC / 异常路径（如 \\server\share\x）会让它内部（ntpath.relpath）
    抛 ValueError：不接住的话 /run 路径拖垮整图提交、/triggers 路由直接 500。
    返回 None 时由调用点按「文件缺失」处理。
    """
    try:
        return folder_paths.get_full_path("loras", _to_native(str(rel)))
    except (ValueError, OSError):
        return None


def _safe_mtime(full):
    """os.path.getmtime 的安全包装：isfile 与 getmtime 之间文件仍可能被删 /
    被占用，竞态失败返回 None，由调用点按「文件缺失 / 无触发词」处理。"""
    try:
        return os.path.getmtime(full)
    except OSError:
        return None


def _terms(raw) -> list:
    """把 `a|b,c，d` 拆成关键词列表（不区分大小写，任一命中即为命中）。"""
    if not raw:
        return []
    return [t.lower() for t in re.split(r"[|,，;；\s]+", str(raw).strip()) if t.strip()]


def _all_loras() -> list:
    """全部 LoRA 的相对路径（正斜杠、已排序、去重）。"""
    try:
        files = folder_paths.get_filename_list("loras")
    except Exception:
        files = []
    return sorted({_to_slash(f) for f in files})


def _loras_rev() -> int:
    """
    LoRA 库的「版本号」= 文件数量。

    IS_CHANGED 只看节点自己的输入，所以「下了一个新 LoRA」这件事它是察觉不到的：
    输入没变 → 输出命中缓存 → 节点压根不执行，新文件永远进不了候选池。
    把数量塞进 IS_CHANGED 就能在增删文件时自动失效，而 folder_paths 自己按目录
    mtime 缓存，这里只是一次 stat 级别的开销。

    改名（数量不变）抓不到，但那种情况下旧的缓存结果本来也还能用。
    """
    try:
        return len(folder_paths.get_filename_list("loras"))
    except Exception:
        return 0


def _all_dirs(files) -> list:
    """从文件列表推导出所有目录层级（含中间层）。"""
    out = set()
    for f in files:
        d = os.path.dirname(f)
        while d:
            out.add(d)
            d = os.path.dirname(d)
    return sorted(out)


def _pick_candidates(folder, keyword, exclude, include_subdirs) -> list:
    files = _all_loras()

    if folder and str(folder).strip() not in (ALL_LABEL, EMPTY_LABEL):
        # 老工作流 / 手填的目录可能是反斜杠、带尾斜杠、大小写也不一定对，
        # 统一成正斜杠 + 小写再比，否则 startswith / dirname 会比较失败，
        # 表现成「明明有 LoRA 却说候选为空」
        base = _to_slash(str(folder)).strip().rstrip("/")
        # base 为空（手填了个 "/"）就当作不过滤，别把候选全筛没
        if base:
            low = base.lower()
            if include_subdirs:
                prefix = low + "/"
                files = [f for f in files if f.lower().startswith(prefix)]
            else:
                files = [f for f in files if os.path.dirname(f).lower() == low]

    inc = _terms(keyword)
    exc = _terms(exclude)
    if inc or exc:
        keep = []
        for f in files:
            fl = f.lower()
            if inc and not any(t in fl for t in inc):
                continue
            if exc and any(t in fl for t in exc):
                continue
            keep.append(f)
        files = keep

    return files


@lru_cache(maxsize=8)
def _load_lora_file(path: str, mtime: float):
    """
    按 (路径, 修改时间) 缓存已解码的 LoRA 权重，避免反复读盘。

    maxsize 原来给 4，一条链上超过 4 个 LoRA 就会来回抖（每轮都重新读盘）。
    8 个足够覆盖常见的「两层加载器 / 6 槽」场景，内存代价也就几个 GB 上限内的
    常驻权重（fp16 LoRA 通常 50~300MB），而 ComfyUI 本身跑一次模型本来就要几个 G。
    """
    return comfy.utils.load_torch_file(path, safe_load=True)


# ----------------------------------------------------------------------------
# 触发词：从 safetensors 头部读，读不到就返回空（绝不猜）
# ----------------------------------------------------------------------------
# 训练工具写触发词的位置五花八门，实测同一台机器上就有三种：
#   kohya   → ss_tag_frequency = {"1_JXPF_cos": {"JXPF_cos": 1}}   （目录名带序号）
#   musubi  → trigger_word = "FJ"
#   ai-toolkit → 三个都没有，只有 ss_output_name = "krea2_raw_20260826_162312"
# 所以这里宁可返回空，也不从文件名硬猜一个词塞进提示词 —— 猜错会把
# "krea2_raw_20260826_162312" 这种训练任务名写进画面。

TRIGGER_MAX_LEN = 48

# 这些词即使出现在 tag 统计里也不当触发词：它们是全库通用的质量/构图词，
# 注入到提示词里没有意义，还会挤占 token。
_GENERIC_TAGS = {
    "masterpiece", "best quality", "high quality", "top quality", "highres",
    "absurdres", "ultra detailed", "highly detailed", "extremely detailed",
    "8k", "4k", "uhd", "hdr", "raw photo", "photo", "photograph", "photorealistic",
    "realistic", "film grain", "depth of field", "bokeh", "sharp focus",
    "1girl", "1boy", "2girls", "solo", "solo focus", "multiple girls",
    "anime", "illustration", "painting", "artwork", "sketch", "cg",
    "full body", "upper body", "lower body", "cowboy shot", "portrait",
    "simple background", "white background", "grey background", "grey backdrop",
    "looking at viewer", "standing", "sitting", "from front", "from side",
}


def _looks_like_trigger(s) -> bool:
    """
    这个词像不像「触发词」。宁可漏，也不要把通用词/任务名当触发词。
    """
    if not isinstance(s, str):
        return False
    s = s.strip().strip(",").strip()
    if not s or len(s) > TRIGGER_MAX_LEN:
        return False
    if s.lower() in _GENERIC_TAGS:
        return False
    # 纯数字 / 纯符号 / 像时间戳（20260826、20260826_162312）
    if re.fullmatch(r"[\d\W_]+", s):
        return False
    if re.search(r"\d{6,}", s):
        return False
    return True


@lru_cache(maxsize=512)
def _lora_trigger(path: str, mtime: float) -> str:
    """
    读一个 LoRA 的触发词，读不到返回 ""。

    只解析 safetensors 的 JSON 头（前 8 字节是头长度），不加载任何张量，
    所以开销接近一次 stat。外面按 (路径, mtime) 缓存，文件换了自动失效。
    """
    try:
        with open(path, "rb") as f:
            raw = f.read(8)
            if len(raw) != 8:
                return ""
            n = struct.unpack("<Q", raw)[0]
            # 头部就是几 MB 的 JSON；超过 100MB 说明不是正常 safetensors
            if n <= 0 or n > 100 * 1024 * 1024:
                return ""
            hdr = json.loads(f.read(n).decode("utf-8", "replace"))
    except Exception:
        return ""
    if not isinstance(hdr, dict):
        return ""

    meta = hdr.get("__metadata__") or {}
    if not isinstance(meta, dict):
        meta = {}

    # 1) 有明确字段的优先。musubi / model-spec / 各种训练脚本的写法
    for key in ("trigger_word", "trigger_phrase", "modelspec.trigger_phrase",
                "ss_trigger_words", "activation_text"):
        v = meta.get(key)
        if _looks_like_trigger(v):
            return v.strip().strip(",").strip()

    # 2) kohya / ai-toolkit 的 tag 统计
    tf = meta.get("ss_tag_frequency")
    if isinstance(tf, str):
        try:
            tf = json.loads(tf)
        except Exception:
            tf = None
    if isinstance(tf, dict) and tf:
        picks, confident = [], True
        for dirname, tags in tf.items():
            if not isinstance(tags, dict) or not tags:
                confident = False
                continue
            # ai-toolkit 把触发词放在目录名里：1_JXPF_cos / 30_foo
            d = re.sub(r"^\d+[_-]", "", str(dirname)).strip()
            if d and d in tags:
                picks.append(d)
            elif len(tags) == 1:
                only = next(iter(tags))
                if _looks_like_trigger(only):
                    picks.append(only)
                else:
                    confident = False
            else:
                # 一个目录里几十个描述词、又看不出哪个是触发词：不猜
                confident = False
        uniq = {}
        for p in picks:
            uniq.setdefault(p.lower(), p)
        if confident and len(uniq) == 1:
            return next(iter(uniq.values()))

    return ""


def _row_trigger(row: dict, rel_name: str) -> str:
    """
    一行的触发词。手填的 trigger 字段优先：
        缺字段 / null  → 自动从文件里读
        ""             → 显式禁用（这一行不注入）
        其它字符串      → 就用它
    """
    if isinstance(row.get("trigger"), str):
        return row["trigger"].strip()
    full = _safe_lora_path(rel_name)
    mt = _safe_mtime(full) if full and os.path.isfile(full) else None
    if mt is None:
        return ""
    return _lora_trigger(full, mt)


def _folder_options() -> list:
    dirs = _all_dirs(_all_loras())
    if not dirs:
        return [EMPTY_LABEL]
    return [ALL_LABEL] + dirs


# ----------------------------------------------------------------------------
# 模糊文本查询：原文子串 / 拼音子串 → 兜底子序列
# ----------------------------------------------------------------------------

@lru_cache(maxsize=8192)
def _py(text: str) -> str:
    """中文转无音调拼音串（保留原有符号），非中文原样。"""
    s = str(text or "")
    try:
        from pypinyin import lazy_pinyin
    except Exception:
        return s.lower()
    try:
        return "".join(lazy_pinyin(s)).lower()
    except Exception:
        return s.lower()


def _subseq_score(term: str, target: str, base: float) -> float:
    """term 的字符按顺序出现在 target 中即算命中，越稠密分越高。"""
    if len(term) < 2:
        return 0.0
    pos, ti = [], 0
    for ch in term:
        f = target.find(ch, ti)
        if f < 0:
            return 0.0
        pos.append(f)
        ti = f + 1
    gaps = sum(pos[i + 1] - pos[i] - 1 for i in range(len(pos) - 1))
    return max(1.0, base - gaps * 6.0 - (len(target) - len(term)) * 0.05)


def _fuzzy_candidates(query, exclude="", dirs=None, files=None) -> list:
    """
    按查询词在 LoRA 相对路径（含合集目录名）里做模糊匹配，返回按相关度降序的列表。

    dirs：目录白名单（相对 loras 根目录，含子目录）。给了就只在这些目录里抽。
    files：精确文件名单（和 dirs 取并集），用来「只抽我挑的这几个」。
          query 为空时直接返回这个范围的**全部**文件（纯范围抽卡）。

    分层策略：
      1. 强命中：原文子串 或 拼音子串（「流萤」能命中「liuyingpifu」）
      2. 强命中为空时才用弱命中：子序列（「星铁流萤」能命中「星穹铁道-流萤」）
    """
    terms = _terms(query)
    exc = _terms(exclude)

    allf = _all_loras()

    pref = []
    for d in dirs or []:
        d = _to_slash(str(d or "")).strip().strip("/").lower()
        if d:
            pref.append(d + "/")

    exact = set()
    for f in files or []:
        k = _to_slash(str(f or "")).strip().lower()
        if k:
            exact.add(k)

    cand = allf
    if pref or exact:
        keep = []
        for f in allf:
            low = f.lower()
            if (pref and any(low.startswith(p) for p in pref)) or (exact and low in exact):
                keep.append(f)
        cand = keep

    if exc:
        cand = [f for f in cand if not any(t in f.lower() for t in exc)]

    if not terms:
        return sorted(cand) if (pref or exact) else []

    strong, weak = [], []
    term_py = [(t, _py(t)) for t in terms]

    for f in cand:
        low = f.lower()
        fpy = None  # 惰性：只有原文没命中时才去转拼音（纯中文查询时能省掉大部分转换）

        best = 0.0
        for t, tp in term_py:
            if t in low:
                best = max(best, 1000.0 - len(low) * 0.1)
                continue
            if not tp:
                continue
            if fpy is None:
                fpy = _py(low)
            if tp in fpy:
                best = max(best, 700.0 - len(fpy) * 0.1)
        if best > 0:
            strong.append((best, f))
            continue

        w = 0.0
        for t, tp in term_py:
            w = max(w, _subseq_score(t, low, 400.0))
            if tp and tp != t:
                if fpy is None:
                    fpy = _py(low)
                w = max(w, _subseq_score(tp, fpy, 260.0))
        if w > 0:
            weak.append((w, f))

    pool = strong or weak
    pool.sort(key=lambda x: (-x[0], x[1]))
    return [f for _, f in pool]


def _parse_count(raw):
    """'2' → 固定 2 个；'1-3' / '1~3' / '1至3' → 区间随机。返回 (lo, hi, is_range)。"""
    s = str(raw if raw is not None else "1").strip()
    m = re.fullmatch(r"(\d+)\s*[-~至]\s*(\d+)", s)
    if m:
        a, b = int(m.group(1)), int(m.group(2))
        return max(1, min(a, b)), max(1, max(a, b)), True
    try:
        v = max(1, int(float(s)))
    except Exception:
        v = 1
    return v, v, False


DEFAULT_WEIGHT = 0.85


def _row_weight(row, default=DEFAULT_WEIGHT) -> float:
    """
    行权重。

    缺字段 / null / 空串 / 非数字 / NaN / inf 一律回落到 default，
    **只有显式写了 0 才表示「这一行不加载」**。

    以前是 `float(row.get("strength", 1.0) or 0.0)` —— `None or 0.0` 得 0，
    于是手改 JSON 写成 `"strength": null` 的那一行会被静默跳过：
    界面照常显示、执行也不报错，只是少打了一个 LoRA，很难查。
    """
    raw = row.get("strength", default)
    if raw is None:
        return default
    if isinstance(raw, str) and not raw.strip():
        return default
    try:
        w = float(raw)
    except (TypeError, ValueError):
        return default
    if w != w or w in (float("inf"), float("-inf")):
        return default
    return w


# ----------------------------------------------------------------------------
# 抽卡计划：只算「本轮每行会加载哪些文件」，不碰模型
# ----------------------------------------------------------------------------
# 提交前的触发词注入需要**提前**知道会抽中什么（提示词在采样器之前就编码完了），
# 所以抽卡从 run() 里抽出来变成纯计算。提交钩子和 run() 都调这一个函数：
#   · 钩子：拿到结果 → 写回 lora_data 的 _ak_pick → 据此注入触发词
#   · run()：读到 _ak_pick 就直接用，不再摇第二次
# 只要两边共用同一份逻辑，"注入的触发词"和"真正加载的 LoRA"就不可能对不上。


def _row_rng(seed, idx):
    """每行独立、可复现的 RNG：同一 seed 下不同行互不干扰。"""
    s = int(seed) & 0xFFFFFFFFFFFFFFFF
    mixed = (s * 6364136223846793005 + idx * 1442695040888963407) & 0xFFFFFFFFFFFFFFFF
    return random.Random(mixed)


def _draw_random_rows(rows, seed, random_on=True):
    """
    算出本轮每一行会加载什么。

    return (picks, warns, misses, skipped)
        picks   {行号: {"names": [...], "hit": 候选数, "tag": "🎲查询词"}}
        warns   [...]  运行时抽不到 / 被固定行占用 —— 不中断流程
        misses  [...]  查询词为空 / 没命中任何文件 —— 属于配置错误，run() 会抛
        skipped 跳过的行数
    """
    picks, warns, misses = {}, [], []
    skipped = 0

    # 固定行占用的文件：随机行绝对不能抽到（否则同一个 LoRA 被打两次补丁，权重翻倍）
    fixed_used = set()
    for row in rows:
        if not isinstance(row, dict) or not row.get("on", True):
            continue
        if str(row.get("mode") or "fixed").lower() == "random":
            continue
        nm = str(row.get("lora") or "").strip()
        if not nm or _row_weight(row) == 0:
            continue
        fixed_used.add(_to_slash(nm).lower())

    # 随机行之间也绝不重复：宁可少抽 / 跳过，也不把同一个 LoRA 打两遍
    rand_used = set()

    for idx, row in enumerate(rows, 1):
        if not isinstance(row, dict):
            skipped += 1
            continue
        if not row.get("on", True):
            skipped += 1
            continue
        if _row_weight(row) == 0:
            skipped += 1
            continue
        if str(row.get("mode") or "fixed").lower() != "random":
            continue
        if not random_on:
            skipped += 1
            continue

        query = str(row.get("query") or "").strip()
        dirs = row.get("dirs") or []
        if isinstance(dirs, str):
            dirs = [dirs]
        dirs = [str(d).strip() for d in dirs if str(d).strip()]
        exact = row.get("files") or []
        if isinstance(exact, str):
            exact = [exact]
        exact = [str(f).strip() for f in exact if str(f).strip()]
        if not query and not dirs and not exact:
            misses.append(f"第 {idx} 行（随机）→ 还没填查询词，也没选抽卡范围")
            continue

        cands = _fuzzy_candidates(query, row.get("exclude", ""), dirs, exact)
        if not cands:
            scope = []
            if dirs:
                scope.append("目录 " + "、".join(dirs))
            if exact:
                scope.append(f"{len(exact)} 个指定文件")
            misses.append(
                f"第 {idx} 行（随机）→ 查询 {query!r} + {' + '.join(scope) or '不限范围'} "
                f"没有命中任何 LoRA（排除词={row.get('exclude')!r}）"
            )
            continue

        if query:
            tag = f"🎲{query}"
        elif dirs:
            tag = "📁" + "、".join(dirs[:2])
        else:
            tag = "📄指定"

        # 提交时已经抽好的（钩子写回的 _ak_pick）：直接用，不再摇第二次
        # 但手贴 API JSON 时这里可能是旧批次 / 手写的：按当前候选集过滤、
        # 再按 count 上限裁剪（"2"→至多 2 个，"1-3"→至多 3 个），
        # 与下面摇新的共用同一套 cands / _parse_count，避免两套语义漂移。
        pre = row.get("_ak_pick")
        if isinstance(pre, list) and pre:
            _, hi, _ = _parse_count(row.get("count", 1))
            cand_set = {c.lower() for c in cands}
            pre = [_to_slash(str(x)) for x in pre if str(x).strip()]
            picked = [x for x in pre
                      if x.lower() in cand_set
                      and x.lower() not in fixed_used and x.lower() not in rand_used]
            picked = picked[:hi]
            if not picked:
                warns.append(f"第 {idx} 行预抽结果为空、不在当前候选集或已被占用，本轮跳过")
                skipped += 1
                continue
            rand_used.update(p.lower() for p in picked)
            picks[idx] = {"names": picked, "hit": len(cands), "tag": tag}
            continue

        rng = _row_rng(seed, idx)
        lo, hi, is_range = _parse_count(row.get("count", 1))
        k = rng.randint(lo, hi) if is_range else lo
        k = max(1, min(k, len(cands)))

        pool = [c for c in cands if c.lower() not in fixed_used]
        if not pool:
            # 「本轮抽不到」而不是「配置错了」：只警告并跳过，
            # 别让整张图因为某一行没得抽就崩掉（批量跑时尤其致命）
            warns.append(f"第 {idx} 行候选 {len(cands)} 个全被固定行占用，本轮跳过")
            skipped += 1
            continue

        fresh = [c for c in pool if c.lower() not in rand_used]
        if not fresh:
            warns.append(f"第 {idx} 行的候选已被前面的随机行抽完，本轮跳过")
            skipped += 1
            continue
        pool = fresh

        want = k
        k = max(1, min(k, len(pool)))
        if k < want:
            warns.append(
                f"第 {idx} 行要抽 {want} 个，没被前面抽过的只剩 {k} 个，本轮抽 {k} 个"
            )
        picked = rng.sample(pool, k)
        rand_used.update(c.lower() for c in picked)
        picks[idx] = {"names": picked, "hit": len(cands), "tag": tag}

    return picks, warns, misses, skipped


# ----------------------------------------------------------------------------
# 节点 1：随机抽取并加载
# ----------------------------------------------------------------------------

class AK_RandomLoraLoader:
    CATEGORY = "🎲 随机LoRA"
    FUNCTION = "run"
    RETURN_TYPES = ("MODEL", "CLIP", "STRING", "STRING")
    RETURN_NAMES = ("model", "clip", "lora_name", "info")

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL", {"tooltip": "上游 UNET / Checkpoint 输出的模型"}),
                "folder": (
                    _folder_options(),
                    {"tooltip": "选一个合集目录，只在该目录（含子目录）内抽取。选「全部」则是整个 LoRA 库"},
                ),
                "seed": (
                    "INT",
                    {"default": 0, "min": 0, "max": 0xFFFFFFFFFFFFFFFF,
                     "tooltip": "random 模式下决定抽中哪个。同 seed + 同候选 = 同结果，可复现"},
                ),
                "pick_mode": (
                    ["random", "sequential"],
                    {"default": "random",
                     "tooltip": "random=按 seed 随机抽（可复现）；sequential=每次运行按文件名顺序取下一个，跑完一轮才循环（适合批量过一遍合集）"},
                ),
                "strength_model": (
                    "FLOAT",
                    {"default": 0.85, "min": -20.0, "max": 20.0, "step": 0.01,
                     "tooltip": "模型侧权重。角色类 0.7~0.9，cos服类 0.8~1.0"},
                ),
                "strength_clip": (
                    "FLOAT",
                    {"default": 0.85, "min": -20.0, "max": 20.0, "step": 0.01,
                     "tooltip": "CLIP 侧权重，一般与 strength_model 保持一致"},
                ),
            },
            "optional": {
                "clip": ("CLIP", {"tooltip": "可选。接上则同时给 CLIP 打 LoRA 补丁"}),
                "keyword": (
                    "STRING",
                    {"default": "", "multiline": False,
                     "tooltip": "文件名关键词过滤，多个用 | 或逗号分隔，任一命中即算（如：流萤|卡提希娅）。留空=不过滤"},
                ),
                "exclude": (
                    "STRING",
                    {"default": "", "multiline": False,
                     "tooltip": "排除关键词，语法同 keyword。比如填 cos服 就只在角色本体 LoRA 里抽"},
                ),
                "include_subdirs": (
                    "BOOLEAN",
                    {"default": True, "tooltip": "True=选中的目录包含其所有子目录；False=只在当前这一层"},
                ),
            },
        }

    @classmethod
    def IS_CHANGED(cls, pick_mode="random", folder="", seed=0,
                   keyword="", exclude="", include_subdirs=True, **kwargs):
        # sequential 模式必须每次执行都重新选，返回 NaN 让 ComfyUI 视为「总是变化」
        if pick_mode == "sequential":
            return float("NaN")
        # 末尾带上 LoRA 数量：新下 / 删掉的模型能让缓存自动失效
        return f"{folder}|{seed}|{keyword}|{exclude}|{include_subdirs}|{_loras_rev()}"

    def run(self, model, folder, seed, pick_mode, strength_model, strength_clip,
            clip=None, keyword="", exclude="", include_subdirs=True):

        cands = _pick_candidates(folder, keyword, exclude, include_subdirs)

        if not cands:
            hint = _folder_options()
            shown = "、".join(hint[:8]) + ("…" if len(hint) > 8 else "")
            raise ValueError(
                f"[随机LoRA] 候选集为空。\n"
                f"  目录 = {folder}\n  关键词 = {keyword!r}   排除 = {exclude!r}\n"
                f"  可用目录（前 8 个）：{shown}\n"
                f"  请检查目录选择与关键词拼写。"
            )

        # 权重也过一遍清洗：手改过的 prompt 里可能是 null / 字符串，
        # 直接 float() 会抛 TypeError，而且下面的 f-string 格式化也会炸
        strength_model = _row_weight({"strength": strength_model}, DEFAULT_WEIGHT)
        strength_clip = _row_weight({"strength": strength_clip}, DEFAULT_WEIGHT)

        key = (folder, str(keyword).strip(), str(exclude).strip(), bool(include_subdirs))
        if pick_mode == "sequential":
            # 游标挂在实例上，别用类属性 —— 否则两个同条件的节点会互相抢进度
            cur = self.__dict__.setdefault("_cursor", {})
            idx = cur.get(key, -1) + 1
            cur[key] = idx
            pos = idx % len(cands)
        else:
            rng = random.Random(int(seed))
            pos = rng.randrange(len(cands))

        name = cands[pos]
        full = _safe_lora_path(name)
        mt = _safe_mtime(full) if full and os.path.isfile(full) else None
        if mt is None:
            raise FileNotFoundError(f"[随机LoRA] 文件不存在：{name}")

        lora = _load_lora_file(full, mt)

        if strength_model == 0 and strength_clip == 0:
            out_model, out_clip = model, clip
        else:
            out_model, out_clip = comfy.sd.load_lora_for_models(
                model, clip, lora, float(strength_model), float(strength_clip)
            )

        info = (
            f"[{pos + 1}/{len(cands)}] {pick_mode} | {name} | "
            f"m={strength_model:.2f} c={strength_clip:.2f}"
        )
        return (out_model, out_clip, name, info)


# ----------------------------------------------------------------------------
# 节点 2：候选预览（给 keyword 做调试用，纯计算无副作用）
# ----------------------------------------------------------------------------

class AK_LoraCandidateInfo:
    CATEGORY = "🎲 随机LoRA"
    FUNCTION = "run"
    RETURN_TYPES = ("INT", "STRING")
    RETURN_NAMES = ("count", "list")

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "folder": (_folder_options(), {"tooltip": "要和加载器里选同一个目录，才能对上数"}),
            },
            "optional": {
                "keyword": ("STRING", {"default": "", "multiline": False,
                                       "tooltip": "文件名关键词，多个用 | 或逗号分隔"}),
                "exclude": ("STRING", {"default": "", "multiline": False,
                                       "tooltip": "排除关键词"}),
                "include_subdirs": ("BOOLEAN", {"default": True,
                                                "tooltip": "是否包含子目录"}),
            },
        }

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # 这个节点的唯一作用就是「把当前的候选清单打出来」。清单本身不进输入签名，
        # 所以只能让它每次都重算（纯计算、无副作用，400 个文件也就 1ms 级）。
        # 以前返回字符串 → 加了新 LoRA 也一直显示旧清单，等于这个节点废了。
        return float("NaN")

    def run(self, folder, keyword="", exclude="", include_subdirs=True):
        cands = _pick_candidates(folder, keyword, exclude, include_subdirs)
        text = "\n".join(cands) if cands else "（空：没有匹配的 LoRA）"
        return (len(cands), text)


# ----------------------------------------------------------------------------
# 节点 3：多 LoRA 堆叠加载器（一体式，不需要 stack + apply 两个节点）
# ----------------------------------------------------------------------------

class AK_MultiLoraLoader:
    CATEGORY = "🎲 随机LoRA"
    FUNCTION = "run"
    RETURN_TYPES = ("MODEL", "CLIP", "STRING")
    RETURN_NAMES = ("model", "clip", "info")
    SLOTS = 6

    @classmethod
    def INPUT_TYPES(cls):
        loras = [NONE_LABEL] + _all_loras()
        req = {
            "model": ("MODEL", {"tooltip": "上游模型 / 上一个 LoRA 加载器的输出"}),
        }
        for i in range(1, cls.SLOTS + 1):
            req[f"lora_{i}"] = (
                loras,
                {"tooltip": f"第 {i} 槽。选「⛔ 无」或把该槽权重设为 0 即跳过。下拉框可输入关键词搜索"},
            )
            req[f"w_{i}"] = (
                "FLOAT",
                {"default": 0.85, "min": -20.0, "max": 20.0, "step": 0.01,
                 "tooltip": "该槽权重。= 0 时这一槽完全不加载（lora 名保留，方便随时恢复）"},
            )
        req["clip_scale"] = (
            "FLOAT",
            {"default": 1.0, "min": -5.0, "max": 5.0, "step": 0.05,
             "tooltip": "CLIP 侧权重 = 模型权重 × 这个系数。不接 clip 时无效"},
        )
        return {"required": req, "optional": {"clip": ("CLIP",)}}

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        keys = [k for k in kwargs
                if k.startswith("lora_") or k.startswith("w_") or k == "clip_scale"]
        # 带上 LoRA 数量：某个槽的文件被删掉时要能重新跑一遍去报错，
        # 否则一直命中缓存，界面上看不出那槽已经失效了
        return "|".join(f"{k}={kwargs[k]}" for k in sorted(keys)) + f"|{_loras_rev()}"

    def run(self, model, clip=None, clip_scale=1.0, **kwargs):
        out_model, out_clip = model, clip
        applied = []
        skipped = 0
        # clip_scale 是 FLOAT，但手改的 prompt 可能是 null —— 默认值兜一下
        clip_scale = _row_weight({"strength": clip_scale}, 1.0)

        for i in range(1, self.SLOTS + 1):
            name = kwargs.get(f"lora_{i}")
            # w_i 显式写 0 才是「这槽不加载」；null / 非数字回落到默认权重，
            # 别静默跳过（和 PowerLoRA 里 strength:null 是同一类坑）
            weight = _row_weight({"strength": kwargs.get(f"w_{i}")}, DEFAULT_WEIGHT)

            if not name or name == NONE_LABEL:
                skipped += 1
                continue
            if weight == 0:
                skipped += 1
                continue

            full = _safe_lora_path(name)
            mt = _safe_mtime(full) if full and os.path.isfile(full) else None
            if mt is None:
                raise FileNotFoundError(
                    f"[多LoRA] 第 {i} 槽的文件不存在：{name}\n"
                    f"  解析路径：{full}\n"
                    f"  可能文件被移动或重命名了，请在该槽重新选一次。"
                )

            lora = _load_lora_file(full, mt)
            out_model, out_clip = comfy.sd.load_lora_for_models(
                out_model, out_clip, lora, weight, weight * float(clip_scale)
            )
            applied.append(f"{os.path.basename(name)}@{weight:.2f}")

        if not applied:
            info = "未加载任何 LoRA（全部为空或权重为 0）"
        else:
            info = f"共 {len(applied)} 个（跳过 {skipped} 槽）：" + " + ".join(applied)
        return (out_model, out_clip, info)


# ----------------------------------------------------------------------------
# 节点 4：Power 式多 LoRA 加载器（行式紧凑 UI，外观由 web/power_lora.js 绘制）
# ----------------------------------------------------------------------------

class AK_PowerLoraLoader:
    """
    数据全部存在 `lora_data` 这一个 JSON 字符串里，前端只负责画。

    行结构（mode 缺省 = fixed，兼容旧工作流）：
        {"on": true, "mode": "fixed",  "lora": "相对路径", "strength": 0.8}
        {"on": true, "mode": "random", "query": "流萤|卡提希娅", "count": "2",
         "exclude": "", "strength": 0.9}

    random 行的含义：用 query 在 LoRA 库（含目录名）里做文本匹配，命中集合里随机抽
    count 个（count 支持 "2" 固定个数，或 "1-3" 区间随机），逐个加载。

    `random_on` 是随机总开关：
        True  → fixed 行 + random 行全部加载
        False → 只加载 fixed 行，random 行完全不参与
    """

    CATEGORY = "🎲 随机LoRA"
    FUNCTION = "run"
    RETURN_TYPES = ("MODEL", "CLIP", "STRING")
    RETURN_NAMES = ("model", "clip", "info")

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL", {"tooltip": "上游模型 / 上一个 LoRA 加载器的输出"}),
                "seed": (
                    "INT",
                    {"default": 0, "min": 0, "max": 0xFFFFFFFFFFFFFFFF,
                     "tooltip": "随机行的抽取种子。点节点上的「⟳ 换一批」会自动 +1。同 seed + 同数据 = 同结果"},
                ),
                "lora_data": (
                    "STRING",
                    {"default": "[]", "multiline": False,
                     "tooltip": "行数据（JSON 数组），由节点界面自动维护。手改会被下次编辑覆盖"},
                ),
                "random_on": (
                    "BOOLEAN",
                    {"default": True, "label_on": "随机 ON", "label_off": "随机 OFF",
                     "tooltip": "随机总开关。关闭后只加载固定行（必定连接的那些），随机行全部跳过"},
                ),
            },
            "optional": {
                "clip": ("CLIP", {"tooltip": "可选。接上则同时给 CLIP 打补丁（权重同模型侧）"}),
            },
        }

    @classmethod
    def IS_CHANGED(cls, lora_data="[]", seed=0, random_on=True, **kwargs):
        # seed 变化 / 开关变化 / 行数据变化 都要重算；否则命中缓存直接跳过。
        # 末尾的 LoRA 数量同理：抽中的文件被删掉时要能重新抽，而不是继续用旧结果。
        # seed 被接线时传进来的是 [node_id, slot] 列表，int() 会抛 TypeError
        # → ComfyUI 兜成 NaN（本节点缓存永久失效 + 警告刷屏），所以安全转换：
        # 数值直接用，其它（含接线）退化成字符串 —— 换接线同样会重算。
        seed_key = seed if isinstance(seed, (int, float)) else str(seed)
        return (
            f"{lora_data}|{seed_key}|{int(bool(random_on))}|{_loras_rev()}"
        )

    def run(self, model, seed=0, lora_data="[]", random_on=True, clip=None):
        try:
            rows = json.loads(lora_data) if lora_data else []
        except Exception:
            raise ValueError(
                f"[PowerLoRA] lora_data 不是合法 JSON：{str(lora_data)[:100]}\n"
                f"  在节点上随便点一下（开关/权重）即可让前端重建数据。"
            )
        if not isinstance(rows, list):
            raise ValueError("[PowerLoRA] lora_data 应为 JSON 数组")

        # 钩子跑过没跑过的判据：提交钩子会把预抽结果写回行的 _ak_pick（随机行），
        # 注入成功后还会给贡献触发词的行写 _ak_injected（含纯固定行）。
        # 两个标记都没有 = 钩子没跑/没注入；老版 ComfyUI 没挂钩子时不会有标记。
        hook_ran = any(
            isinstance(r, dict)
            and (
                (isinstance(r.get("_ak_pick"), list) and r["_ak_pick"])
                or r.get("_ak_injected")
            )
            for r in rows
        )

        out_model, out_clip = model, clip
        applied, missing, warns, picks = [], [], [], []
        trigs = []  # 本轮实际加载到的 LoRA 各自的触发词，只用于 info 展示

        # 抽卡 = 纯计算。提交钩子用的是同一个函数，所以这里读到的 _ak_pick
        # 就是钩子算好、并据此注入了触发词的那一批，不会错位。
        plan, plan_warns, plan_misses, skipped = _draw_random_rows(rows, seed, random_on)
        warns.extend(plan_warns)
        missing.extend(plan_misses)

        for idx, row in enumerate(rows, 1):
            if not isinstance(row, dict) or not row.get("on", True):
                continue
            weight = _row_weight(row)
            if weight == 0:
                continue

            if str(row.get("mode") or "fixed").lower() == "random":
                if not random_on:
                    continue
                p = plan.get(idx)
                if not p:
                    continue  # 跳过 / 未命中，plan 里已经统计过

                loaded = []
                for name in p["names"]:
                    full = _safe_lora_path(name)
                    mt = _safe_mtime(full) if full and os.path.isfile(full) else None
                    if mt is None:
                        warns.append(f"第 {idx} 行→文件不存在，已跳过：{name}")
                        continue
                    lora = _load_lora_file(full, mt)
                    out_model, out_clip = comfy.sd.load_lora_for_models(
                        out_model, out_clip, lora, weight, weight
                    )
                    loaded.append(name)
                    applied.append(
                        f"[{p['tag']} {len(p['names'])}/{p['hit']}] "
                        f"{os.path.basename(_to_native(name))}@{weight:.2f}"
                    )
                    t = _row_trigger(row, name)
                    if t:
                        trigs.append(t)

                if loaded:
                    picks.append({
                        "i": idx,
                        "names": loaded,
                        "hit": p["hit"],
                        "count": len(loaded),
                    })
                else:
                    skipped += 1
                continue


            name = row.get("lora") or ""
            if not name:
                skipped += 1
                continue

            full = _safe_lora_path(name)
            mt = _safe_mtime(full) if full and os.path.isfile(full) else None
            if mt is None:
                missing.append(f"第 {idx} 行 → {name}")
                continue

            lora = _load_lora_file(full, mt)
            out_model, out_clip = comfy.sd.load_lora_for_models(
                out_model, out_clip, lora, weight, weight
            )
            base = os.path.basename(_to_native(name))
            applied.append(f"{base}@{weight:.2f}")
            t = _row_trigger(row, name)
            if t:
                trigs.append(t)

        if missing:
            raise FileNotFoundError(
                "[PowerLoRA] 以下行无法加载，请在节点里修正：\n  " + "\n  ".join(missing)
            )

        if not applied:
            why = "" if random_on else "（随机已关闭，只走固定行）"
            info = f"未加载任何 LoRA{why}（跳过 {skipped} 行）"
        else:
            info = (
                f"{len(applied)} 个（跳过 {skipped} 行，seed={int(seed)}"
                f"{'' if random_on else '，随机已关闭'}）：" + " + ".join(applied)
            )
        if warns:
            # 运行时警告（抽不到 / 文件被删）不中断流程，但要在 info 里说清楚
            info += "  ⚠ " + "；".join(warns)

        if trigs:
            seen_t, uniq_t = set(), []
            for t in trigs:
                if t.lower() not in seen_t:
                    seen_t.add(t.lower())
                    uniq_t.append(t)
            if hook_ran:
                info += "  ⚡ 触发词已注入：" + ", ".join(uniq_t)
            else:
                info += ("  ⚡ 触发词已识别、注入未确认"
                         "（钩子未挂钩子或本轮无正向链）：" + ", ".join(uniq_t))

        ui = {"ak_picks": [json.dumps(picks, ensure_ascii=False)]}
        return {"ui": ui, "result": (out_model, out_clip, info)}


# ----------------------------------------------------------------------------
# 触发词注入：节点 + 提交钩子
# ----------------------------------------------------------------------------
# 为什么必须走「提交钩子」而不是在 run() 里做：
#   提示词在 CLIPTextEncode 就编码完了，而它跟 LoRA 节点之间没有任何连线，
#   ComfyUI 会先执行它。等 run() 知道自己抽到哪个 LoRA 时，文本早就编码完了。
#   提交前（/prompt 入库之前）是唯一能改到文本、又不用用户接线的时机。
#
# 钩子的改动只作用于「本次提交的 prompt 数据」，不会写回工作流文件。

_INJECT_CLASS = "AK_TriggerInject"
_LOADER_CLASSES = ("AK_PowerLoraLoader",)


class AK_TriggerInject:
    """
    把触发词拼到提示词最前面。

    通常不用手动使用：提交钩子会自动插到正向文本编码节点前面。
    手动加它的场合主要是排查 —— 想看「加触发词 / 不加」的差别时，
    把它串在 CLIPTextEncode 的 text 前面即可。
    """

    CATEGORY = "🎲 随机LoRA"
    FUNCTION = "run"
    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("text",)

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "triggers": (
                    "STRING",
                    {"default": "", "multiline": False,
                     "tooltip": "要前置的触发词，逗号分隔"},
                ),
            },
            "optional": {
                "text": (
                    "STRING",
                    {"default": "", "multiline": True,
                     "tooltip": "原提示词。可接字符串来源，也可直接填"},
                ),
            },
        }

    def run(self, triggers="", text=""):
        t = str(triggers or "").strip().strip(",").strip()
        body = str(text or "")
        if not t:
            return (body,)
        if not body.strip():
            return (t,)
        return (f"{t}, {body}",)


def _iter_link_ids(node):
    for v in (node.get("inputs") or {}).values():
        if (isinstance(v, list) and len(v) == 2
                and isinstance(v[0], str) and isinstance(v[1], int)):
            yield v[0]


def _collect_text_nodes(prompt):
    """
    返回 (正向文本编码节点 id 集合, 负向集合)。

    判据：从采样器 / 引导器的 positive、negative 输入反向走条件链，
    走到 class_type 含 "TextEncode" 的节点就算命中。

    条件链上遇到 ZeroOut 直接停 —— 那是把条件清零，属于负向分支，
    继续往上走会把真正的负面提示词误判成正向。
    """
    pos, neg = set(), set()

    def walk(start, bucket):
        stack, seen = [start], set()
        while stack:
            nid = stack.pop()
            if nid in seen or nid not in prompt:
                continue
            seen.add(nid)
            node = prompt.get(nid)
            if not isinstance(node, dict):
                continue
            ct = str(node.get("class_type") or "")
            if "ZeroOut" in ct:
                continue
            if "TextEncode" in ct:
                bucket.add(nid)
                continue
            stack.extend(_iter_link_ids(node))

    for node in prompt.values():
        if not isinstance(node, dict):
            continue
        ct = str(node.get("class_type") or "")
        if not ("Sampler" in ct or "Guider" in ct):
            continue
        ins = node.get("inputs")
        if not isinstance(ins, dict):
            continue
        for key, bucket in (("positive", pos), ("negative", neg)):
            v = ins.get(key)
            if (isinstance(v, list) and len(v) == 2
                    and isinstance(v[0], str)):
                walk(v[0], bucket)

    return pos, neg


def _as_int(v, default=0):
    if isinstance(v, list):  # 接的是线，运行时才知道值
        return default
    try:
        return int(v)
    except (TypeError, ValueError):
        return default


def _as_bool(v, default=True):
    if isinstance(v, list):
        return default
    if isinstance(v, str):
        return v.strip().lower() not in ("false", "0", "no", "")
    return bool(v)


def _next_node_id(prompt, used):
    """挑一个没被占用的纯数字 id。非数字 id 在部分 ComfyUI 版本里会出问题。"""
    mx = 0
    for k in list(prompt.keys()) + list(used):
        try:
            mx = max(mx, int(k))
        except (TypeError, ValueError):
            pass
    nid = str(mx + 1)
    while nid in prompt or nid in used:
        mx += 1
        nid = str(mx + 1)
    used.add(nid)
    return nid


def inject_triggers_into_prompt(json_data):
    """
    提交前钩子的入口。

    整段包一层 try：注入是「锦上添花」，绝不能因为某个 LoRA 文件头损坏、
    路径异常之类的边角情况把用户的提交搞失败。真出错就这轮不注入。
    """
    try:
        return _inject_impl(json_data)
    except Exception as exc:
        print(f"[LoRA Roulette] 触发词注入已跳过（{type(exc).__name__}: {exc}）")
        return json_data


def _inject_impl(json_data):
    """
    提交前钩子的主体：

      1. 对每个行式加载器，先算清本轮会抽中哪些文件（和 run() 同一个函数）
      2. 把结果写回 lora_data 的 _ak_pick，run() 不再重摇
      3. 收集这些文件的触发词，插到「正向文本编码」节点前面

    任何一步出错都只是本轮不注入，绝不会让提交失败 ——
    外层 trigger_on_prompt 本身也吃异常，这里再兜一层是为了不留半截改动。
    """
    if not isinstance(json_data, dict):
        return json_data
    prompt = json_data.get("prompt")
    if not isinstance(prompt, dict) or not prompt:
        return json_data

    loaders = [
        node for node in prompt.values()
        if isinstance(node, dict) and node.get("class_type") in _LOADER_CLASSES
    ]
    if not loaders:
        return json_data

    triggers, seen = [], set()
    pending_inject = []  # [(ins, rows, contrib行下标)]，插入成功后才写回 _ak_injected

    def add(t):
        t = str(t or "").strip().strip(",").strip()
        if t and t.lower() not in seen:
            seen.add(t.lower())
            triggers.append(t)

    for node in loaders:
        ins = node.get("inputs")
        if not isinstance(ins, dict):
            continue
        try:
            rows = json.loads(ins.get("lora_data") or "[]")
        except Exception:
            continue
        if not isinstance(rows, list) or not rows:
            continue

        seed = _as_int(ins.get("seed", 0), 0)
        random_on = _as_bool(ins.get("random_on", True), True)

        picks, _w, _m, _s = _draw_random_rows(rows, seed, random_on)

        changed = False
        for idx, p in picks.items():
            if 1 <= idx <= len(rows) and isinstance(rows[idx - 1], dict):
                rows[idx - 1]["_ak_pick"] = list(p["names"])
                changed = True
        if changed:
            ins["lora_data"] = json.dumps(rows, ensure_ascii=False)

        contrib = []  # 本节点里产出了可读触发词的行下标
        for idx, row in enumerate(rows, 1):
            if not isinstance(row, dict) or not row.get("on", True):
                continue
            if _row_weight(row) == 0:
                continue
            if str(row.get("mode") or "fixed").lower() == "random":
                if not random_on:
                    continue
                got = (picks.get(idx) or {}).get("names") or []
            else:
                nm = str(row.get("lora") or "").strip()
                got = [nm] if nm else []
            for nm in got:
                before = len(triggers)
                add(_row_trigger(row, nm))
                if len(triggers) > before:
                    contrib.append(idx)
        if contrib:
            pending_inject.append((ins, rows, contrib))

    if not triggers:
        return json_data

    pos, _neg = _collect_text_nodes(prompt)
    if not pos:
        # 一条正向链都找不到就别硬塞：宁可这轮没有触发词，
        # 也不能把角色词加进负面条件里（那等于反向压制这个角色）
        return json_data

    text = ", ".join(triggers)
    used_ids = set()
    touched = False  # 至少更新/插入了一个注入节点才算"注入成功"

    for nid in sorted(pos):
        node = prompt.get(nid)
        if not isinstance(node, dict):
            continue
        ins = node.get("inputs")
        if not isinstance(ins, dict):
            continue
        old = ins.get("text")
        if old is None:
            continue

        # 已经注入过（重复提交 / 用户手放了本节点）→ 只更新触发词
        prev_id = None
        if (isinstance(old, list) and len(old) == 2
                and isinstance(old[0], str)
                and isinstance(prompt.get(old[0]), dict)
                and prompt[old[0]].get("class_type") == _INJECT_CLASS):
            prev_id = old[0]
        if prev_id:
            prompt[prev_id].setdefault("inputs", {})["triggers"] = text
            touched = True
            continue

        new_id = _next_node_id(prompt, used_ids)
        prompt[new_id] = {
            "class_type": _INJECT_CLASS,
            "inputs": {"triggers": text, "text": old},
        }
        ins["text"] = [new_id, 0]
        touched = True

    # 注入真的发生了，才给贡献了触发词的行写 _ak_injected 标记：
    # run() 靠它如实报告"已注入"（纯固定行工作流没有 _ak_pick，靠这个标记）。
    if touched and pending_inject:
        for ins_l, rows_l, contrib_l in pending_inject:
            for idx in contrib_l:
                if 1 <= idx <= len(rows_l) and isinstance(rows_l[idx - 1], dict):
                    rows_l[idx - 1]["_ak_injected"] = True
            ins_l["lora_data"] = json.dumps(rows_l, ensure_ascii=False)

    return json_data


def _install_prompt_hook():
    try:
        from server import PromptServer

        ps = PromptServer.instance
        if not hasattr(ps, "on_prompt_handlers"):
            print("[LoRA Roulette] 触发词自动注入未启用：当前 ComfyUI 没有 on_prompt_handlers"
                  "（版本过旧），可手动串 AK_TriggerInject 节点")
            return
        # 热重载时别重复挂（挂两次会往同一个节点插两层）
        for h in ps.on_prompt_handlers:
            if getattr(h, "__name__", "") == "inject_triggers_into_prompt":
                return
        ps.add_on_prompt_handler(inject_triggers_into_prompt)
    except Exception as exc:  # 老版本 / 非标准入口：退回手动接线，不影响出图
        print(f"[LoRA Roulette] 触发词自动注入未启用：{exc}")


NODE_CLASS_MAPPINGS = {
    "AK_RandomLoraLoader": AK_RandomLoraLoader,
    "AK_LoraCandidateInfo": AK_LoraCandidateInfo,
    "AK_MultiLoraLoader": AK_MultiLoraLoader,
    "AK_PowerLoraLoader": AK_PowerLoraLoader,
    "AK_TriggerInject": AK_TriggerInject,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "AK_RandomLoraLoader": "🎲 随机LoRA加载器（按合集抽）",
    "AK_LoraCandidateInfo": "🔍 随机LoRA·候选预览",
    "AK_MultiLoraLoader": "🧱 多LoRA堆叠加载器（6槽）",
    "AK_PowerLoraLoader": "⚡ Power LoRA Loader（行式）",
    "AK_TriggerInject": "⚡ 触发词注入（自动插入）",
}

WEB_DIRECTORY = "./web"


# ----------------------------------------------------------------------------
# 前端用的实时 LoRA 清单
# ----------------------------------------------------------------------------
# 前端原来是翻 LoraLoader 的 nodeDef 拿列表的，问题是那份数据只在页面加载时取一次，
# 新下载的 LoRA 不刷新页面就看不到；而且没有 LoraLoader 节点时直接是空的。
# 这里给一个只读接口，返回和 _fuzzy_candidates 完全同源的相对路径。

def _register_routes():
    try:
        from aiohttp import web
        from server import PromptServer

        @PromptServer.instance.routes.get("/ak_loraroulette/loras")
        async def _ak_list_loras(request):
            import asyncio

            loop = asyncio.get_running_loop()
            files = await loop.run_in_executor(None, _all_loras)
            return web.json_response({"version": __version__, "files": files})

        @PromptServer.instance.routes.post("/ak_loraroulette/preview")
        async def _ak_preview(request):
            """
            给界面上的查询行做「实时命中数」。

            body: {"query": "", "exclude": "", "dirs": [...], "files": [...], "fixed": [...]}
            resp: {"count": N, "sample": [命中的前若干个]}

            fixed 是「固定行已经占用的文件」—— 执行时会从随机池里剔掉，
            这里也要剔，否则界面会显示 ≈1 但实际一个都抽不到。

            和数据层同一个 _fuzzy_candidates，所以界面上显示的数字
            就是执行时真正会参与抽卡的集合大小。
            """
            import asyncio

            try:
                data = await request.json()
            except Exception:
                data = {}
            if not isinstance(data, dict):
                data = {}

            def _pick_list(key):
                v = data.get(key) or []
                if isinstance(v, str):
                    v = [v]
                return [str(x) for x in v if str(x).strip()] if isinstance(v, list) else []

            query = str(data.get("query") or "")
            exclude = str(data.get("exclude") or "")
            dirs, files = _pick_list("dirs"), _pick_list("files")
            taken = {_to_slash(x).strip().lower() for x in _pick_list("fixed")}
            if not query.strip() and not dirs and not files:
                return web.json_response({"count": 0, "sample": []})

            loop = asyncio.get_running_loop()
            cands = await loop.run_in_executor(
                None, _fuzzy_candidates, query, exclude, dirs, files
            )
            if taken:
                cands = [c for c in cands if c.lower() not in taken]
            return web.json_response({"count": len(cands), "sample": cands[:15]})

        @PromptServer.instance.routes.post("/ak_loraroulette/triggers")
        async def _ak_triggers(request):
            """
            批量查触发词，给界面上每行显示 ⚡ 徽章。

            body: {"files": ["相对路径", ...]}
            resp: {"相对路径": "触发词"}   —— 只含能识别到触发词的那些

            只读 safetensors 头部，不加载权重；外面还有 lru_cache，
            同一个文件查第二次基本不花时间。
            """
            import asyncio

            try:
                data = await request.json()
            except Exception:
                data = {}
            raw = data.get("files") if isinstance(data, dict) else None
            if isinstance(raw, str):
                raw = [raw]
            names = [str(x) for x in (raw or []) if str(x).strip()][:200]

            def work():
                out = {}
                for rel in names:
                    full = _safe_lora_path(rel)
                    mt = _safe_mtime(full) if full and os.path.isfile(full) else None
                    if mt is None:
                        continue  # 解析失败 / 文件缺失：跳过该条目，别 500
                    t = _lora_trigger(full, mt)
                    if t:
                        out[rel] = t
                return out

            loop = asyncio.get_running_loop()
            return web.json_response(await loop.run_in_executor(None, work))

        @PromptServer.instance.routes.get("/ak_loraroulette/status")
        async def _ak_status(request):
            """
            自检：重启后访问这个地址就知道触发词注入有没有装上。

            hook 为 false 通常意味着这份代码是热更新进去的（没重启），
            或者 ComfyUI 版本太老没有 add_on_prompt_handler。
            """
            hooks = getattr(PromptServer.instance, "on_prompt_handlers", []) or []
            return web.json_response({
                "version": __version__,
                "trigger_inject": {
                    "node_registered": _INJECT_CLASS in NODE_CLASS_MAPPINGS,
                    "hook_registered": any(
                        getattr(h, "__name__", "") == "inject_triggers_into_prompt"
                        for h in hooks
                    ),
                    "loader_classes": list(_LOADER_CLASSES),
                },
            })

    except Exception as exc:  # 老版本 / 导入失败：前端会自动退回读 nodeDef
        print(f"[LoRA Roulette] 未能注册 /ak_loraroulette/* 路由：{exc}")


_register_routes()
_install_prompt_hook()
