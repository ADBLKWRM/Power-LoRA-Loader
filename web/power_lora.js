/*
 * ⚡ Power LoRA Loader — ComfyUI 胶水层
 *
 * 面板本身是 DOM（web/panel_ui.js），所以有真正的输入框、复选框多选、可靠的按钮。
 * 数据仍然只存在后端 required 的 lora_data (STRING / JSON) 里。
 *
 * 行结构：
 *   { on, mode:"fixed",  lora, strength }
 *   { on, mode:"random", query, count, exclude, strength }
 */

import { app } from "../../scripts/app.js";
import { api as comfyApi } from "../../scripts/api.js";
import {
  createPanel,
  panelHeight,
  rowWeight,
  ERR_H,
  openLoraPicker,
  openScopePicker,
  openQueryDialog,
  closeAllPopups,
  injectCSS,
} from "./panel_ui.js";

/** 需要藏起来的原生 widget（全部由面板接管） */
const HIDE = new Set(["lora_data", "seed", "random_on", "control_after_generate"]);

const blankRow = () => ({ on: true, mode: "fixed", lora: "", strength: 0.85 });
const blankQuery = () => ({
  on: true,
  mode: "random",
  query: "",
  count: "2",
  exclude: "",
  strength: 0.85,
});

/* ------------------------------------------------------------ 数据 */

function dataWidget(node) {
  return node.widgets?.find((w) => w.name === "lora_data");
}
function seedWidget(node) {
  return node.widgets?.find((w) => w.name === "seed");
}
function randomWidget(node) {
  return node.widgets?.find((w) => w.name === "random_on");
}

function readRows(node) {
  const w = dataWidget(node);
  if (!w) return [];
  try {
    const v = JSON.parse(w.value || "[]");
    node._akParseErr = false; // 解析成功：清掉只读标记
    return Array.isArray(v) ? v : [];
  } catch {
    // 解析失败：widget 的原始字符串保持不动（任何编辑都不写回，避免被静默覆盖成空行），
    // 面板顶部显示错误条，由用户选「清空重填」或「暂不处理」（只读）
    node._akParseErr = w.value || "";
    return [];
  }
}

function rowsOf(node) {
  if (!Array.isArray(node._akRows)) {
    // 手改过的 lora_data 里可能混进字符串 / 数组（比如 ["流萤.safetensors"]）。
    // 严格模式下 Object.assign 到字符串上会直接抛 TypeError，整个面板就废了 —— 先筛掉。
    const sane = readRows(node).filter(
      (x) => x && typeof x === "object" && !Array.isArray(x)
    );
    node._akRows = sane.length ? sane : [blankRow()];
  }
  if (!node._akRows.length) node._akRows = [blankRow()];
  return node._akRows;
}

/**
 * 去掉 UI 私有字段，只留后端认识的。
 * 注意：dirs / files / query / count 这些「另一模式」的字段也要留着，
 * 否则切一次模式或保存一次就把配置丢了（曾经 dirs 就是这样丢的）。
 */
function clean(rows) {
  return rows.map((r) => {
    const mode = r.mode === "random" ? "random" : "fixed";
    // 与面板显示完全同语义（rowWeight）：缺失 / "" / 非数字 → 0.85，显式 0 才是 0。
    // 以前 "" 会被当成 0 写回，那一行就被后端当成「权重 0」静默跳过 ——
    // 用户只会看到「怎么少加载了一个」，而面板上明明显示 0.85。
    const st = Math.round(rowWeight(r) * 100) / 100;
    const o = {
      on: r.on !== false,
      mode,
      strength: st,
    };
    if (r.lora) o.lora = String(r.lora);
    if (r.query) o.query = String(r.query);
    if (r.count != null && r.count !== "") o.count = String(r.count);
    if (r.exclude) o.exclude = String(r.exclude);
    if (Array.isArray(r.dirs) && r.dirs.length) o.dirs = r.dirs.map(String);
    if (Array.isArray(r.files) && r.files.length) o.files = r.files.map(String);
    // trigger：缺省 = 自动从 safetensors 里读；"" = 这一行不注入；其它 = 手填覆盖。
    // 空串必须原样保留 —— 它和「没有这个字段」是两种含义，不能当成没填丢掉。
    if (typeof r.trigger === "string") o.trigger = r.trigger;
    if (mode === "fixed" && !o.lora) o.lora = "";
    if (mode === "random" && o.count == null) o.count = "1";
    return o;
  });
}

function commit(node) {
  const w = dataWidget(node);
  // lora_data 解析失败（只读期间）：不写回，否则任何编辑都会把原始字符串静默覆盖成空行
  if (w && !node._akParseErr) w.value = JSON.stringify(clean(rowsOf(node)));
  node.setDirtyCanvas?.(true, true);
}

/** 丢掉「上一轮抽到的东西」——查询条件一变它就不作数了 */
function dropPick(row) {
  if (!row) return;
  delete row._picked;
  delete row._pickedFull;
  // 后端钩子契约字段（提交钩子把预抽结果写进 lora_data 的 _ak_pick）：
  // 不删的话，手贴进来的旧数据会被后端直接复用，不再重抽
  delete row._ak_pick;
}

/**
 * 这一行是不是随机行。
 * 后端是 `str(mode).lower()` 比较的，前端也必须按同一规则判断 ——
 * 手改出来的 "Random" / "RANDOM" 否则会被当成固定行（两边行为不一致）。
 */
function isRandomRow(r) {
  return String(r?.mode || "fixed").toLowerCase() === "random";
}

/* ------------------------------------------------------------ LoRA 列表 */

function readFromNodeDefs() {
  const from = (obj) => {
    const lst = obj?.input?.required?.lora_name?.[0];
    return Array.isArray(lst) && lst.length ? lst : null;
  };
  try {
    const defs = app.getNodeDefs?.() || app.nodeDefs || {};
    let list = from(defs["LoraLoader"]);
    if (!list) {
      const nt = LiteGraph?.registered_node_types || {};
      list = from(nt["LoraLoader"]?.nodeData);
    }
    if (list) return [...list].sort((a, b) => a.localeCompare(b, "zh"));
  } catch (e) {
    /* ignore */
  }
  return [];
}

let loraCache = { t: 0, v: [] };

/** 同步版：只有拿不到后端接口时才用 */
function getLoraList() {
  if (loraCache.v.length && Date.now() - loraCache.t < 3000) return loraCache.v;
  const v = readFromNodeDefs();
  loraCache = { t: Date.now(), v };
  return v;
}

/**
 * 统一的取数入口：优先走 ComfyUI 的 api（它会补 /api 前缀、带鉴权头、
 * 兼容反代到子路径），没有就退回原生 fetch。
 */
async function akFetch(path, init) {
  if (comfyApi?.fetchApi) return comfyApi.fetchApi(path, init);
  const url = comfyApi?.apiURL ? comfyApi.apiURL(path) : path;
  return fetch(url, init);
}

/* ---------------------------------------------------- 触发词（只读展示） */

// rel 路径 → 触发词（"" 也算缓存，代表「查过了，没有」）
const trigCache = Object.create(null);
let trigBusy = false;

/**
 * 批量问后端要触发词。
 *
 * 只查缓存里没有的；正在查的时候再调就直接跳过 —— 重画面板会触发它，
 * 不挡住的话一次 refresh 能打出好几个重复请求。
 * 查不到就什么都不显示，绝不影响出图。
 */
async function fetchTriggers(names, done, _retry = 0) {
  const need = [];
  for (const n of new Set(names)) {
    if (typeof n === "string" && n && !(n in trigCache)) need.push(n);
  }
  if (!need.length) {
    done?.();
    return;
  }
  if (trigBusy) {
    // 另一个面板正在查：等它结束再来一次，别把这次的回调吞掉
    if (_retry < 3) setTimeout(() => fetchTriggers(names, done, _retry + 1), 150);
    return;
  }
  trigBusy = true;
  let got = null;
  try {
    const r = await akFetch("/ak_loraroulette/triggers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files: need }),
    });
    if (r.ok) got = await r.json();
  } catch {
    got = null;
  } finally {
    trigBusy = false;
  }
  // 请求失败也要落缓存，否则每次 refresh 都会再打一次
  for (const n of need) trigCache[n] = got?.[n] || "";
  done?.();
}

/**
 * 异步版：直接问后端要 models/loras 的实时清单。
 * 比翻 LoraLoader 的 nodeDef 靠谱 —— 新下的 LoRA 不用刷新页面就能选到，
 * 而且路径格式跟后端 _fuzzy_candidates 完全同源。
 */
async function loraFiles() {
  try {
    const r = await akFetch("/ak_loraroulette/loras", { cache: "no-store" });
    if (r.ok) {
      const j = await r.json();
      if (Array.isArray(j?.files) && j.files.length) {
        loraCache = { t: Date.now(), v: j.files };
        return j.files;
      }
    }
  } catch (e) {
    /* 老后端 / 断网 → 回退 */
  }
  return getLoraList();
}

/**
 * 实时命中数：让「查询词到底能抽到几个」在界面上就能看见，不用等执行报错。
 *
 * 要把「固定行已经占用的 LoRA」一起带过去：后端抽卡时会把这些从池子里剔除，
 * 界面如果只报原始命中数，就会出现「≈1 但一行都没抽到」这种对不上的情况。
 */
async function previewMatch(node, row) {
  const fixed = rowsOf(node)
    .filter((r) => {
      if (!r || r === row || r.on === false) return false;
      if (isRandomRow(r)) return false;
      if (!r.lora) return false;
      // 后端 _row_weight 把 "" / null / "abc" 一律当 0.85（只有显式 0 才不加载），
      // 这里必须用同一个判断，否则「固定行占用了哪些文件」会和执行时对不上，
      // 界面算出 ≈N 但实际抽不到 N 个。
      return rowWeight(r) !== 0;
    })
    .map((r) => String(r.lora));

  const body = {
    query: String(row?.query || ""),
    exclude: String(row?.exclude || ""),
    dirs: Array.isArray(row?.dirs) ? row.dirs : [],
    files: Array.isArray(row?.files) ? row.files : [],
    fixed,
  };
  if (!body.query.trim() && !body.dirs.length && !body.files.length) return null;
  try {
    const r = await akFetch("/ak_loraroulette/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j?.count === "number" ? j : null;
  } catch (e) {
    return null;
  }
}

/* ------------------------------------------------------------ 隐藏原生 widget */

/**
 * 藏起原生 widget。给 -4 是刻意的：litegraph 布局是 `y += 控件高 + 4`，
 * 所以 -4 正好让这个控件占 0 像素；给 0 反而会留下 4px 空隙。
 *
 * 新版前端（1.5x 的 vue 布局）改看 `computeLayoutSize()`，
 * 只覆盖 computeSize 会留下一条空行 —— 两个都盖掉才算真藏住。
 */
function hideWidget(w) {
  if (!w || w.__akHid) return;
  w.__akHid = true;
  w.computeSize = () => [0, -4];
  w.computeLayoutSize = () => ({ minWidth: 0, minHeight: 0, maxWidth: 0, maxHeight: 0 });
  w.draw = () => {};
}

function sweepHidden(node) {
  for (const w of node.widgets || []) {
    if (!HIDE.has(w.name)) continue;
    // seed 的「生成后控制」如果还是 randomize，每次执行都会偷偷改 seed，
    // 那「同 seed 同结果」和「⟳ 换一批」就全废了。强制钉成 fixed。
    if (w.name === "control_after_generate" && w.value !== "fixed") w.value = "fixed";
    hideWidget(w);
  }
}

/* ------------------------------------------------------------ 尺寸 */

/**
 * 面板内容区的最小宽度。
 * 一行固定内容 ≈ 圆点 13 + 徽章 22 + 📁 22 + 数量 42 + 命中数 26 + 权重组 76 + ✕ 18
 * + 间隙 32 + 内边距 14 ≈ 265，留出能打字的查询框，360 才不至于把查询框压没。
 */
const PANEL_W = 360;
/** ComfyUI 的 DOM widget 默认左右各留 10px（DOMWidgetImpl.DEFAULT_MARGIN） */
const DEF_MARGIN = 10;

function domMargin(node) {
  const m = Number(node._akDom?.margin);
  return Number.isFinite(m) ? m : DEF_MARGIN;
}

/**
 * 要报给前端的「控件高度」。
 *
 * 前端拿它当**外框**用，元素盒子是 `computedHeight - 2×margin`（宽高都是，
 * 见 GraphView 里的 `size = [node.width - t*2, computedHeight - t*2]`），
 * 四周各留 margin。所以这里必须把上下两条 margin 加回去，否则面板会比
 * 自己的盒子高 2×margin，底栏就会压过下边距、探到节点边框外面去。
 */
function widgetH(node) {
  const errH = node._akParseErr ? ERR_H : 0; // 错误提示条显示时面板加高这一点
  return panelHeight(rowsOf(node).length, errH) + domMargin(node) * 2;
}

function fitNode(node) {
  try {
    const m = domMargin(node);
    const minNodeW = PANEL_W + m * 2;
    let h = node.computeSize()[1];
    // 有些前端版本 calc 时不计 DOM widget，拿它的实际落点再兜一底
    const dw = node._akDom;
    if (dw && typeof dw.last_y === "number" && dw.last_y > 0) {
      h = Math.max(h, dw.last_y + widgetH(node));
    }
    const w = Math.max(node.size?.[0] || 0, minNodeW);
    node.setSize([w, h]);
    syncWidth(node);
  } catch (e) {
    /* ignore */
  }
}

/**
 * 面板根节点必须是「确定的像素宽」，而且要扣掉 DOM widget 自带的左右 margin，
 * 否则面板会比节点边框宽出 2×margin —— 也就是之前「画到节点外面」的那 10~20px。
 * 最后再拿容器的真实宽度校一次，兼容不同版本对 margin 的处理差异。
 */
function syncWidth(node) {
  const r = node._akRoot;
  if (!r) return;
  const m = domMargin(node);
  const w = Math.max(PANEL_W, Math.round(node.size?.[0] || 0) - m * 2);
  r.style.width = w + "px";
  const cw = Math.round(r.parentElement?.clientWidth || 0);
  if (cw > 100 && Math.abs(cw - w) > 4) r.style.width = cw + "px";
}

/* ------------------------------------------------------------ 注册 */

app.registerExtension({
  name: "AK.PowerLoraLoader",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== "AK_PowerLoraLoader") return;

    const onCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const r = onCreated?.apply(this, arguments);
      const node = this;
      injectCSS();

      // 先接管 addWidget，后续由前端补加的 control_after_generate 也能立刻藏掉
      const origAdd = node.addWidget?.bind(node);
      if (origAdd) {
        node.addWidget = function (type, name, ...rest) {
          const w = origAdd(type, name, ...rest);
          if (HIDE.has(name)) hideWidget(w);
          return w;
        };
      }
      sweepHidden(node);

      if (typeof node.addDOMWidget !== "function") {
        // 极端降级：保留原生 widget，用户仍可手改 JSON
        console.warn("[AK] 当前前端不支持 addDOMWidget，退回原生控件");
        return r;
      }

      const root = document.createElement("div");
      node._akRoot = root;
      const domWidget = node.addDOMWidget("ak_panel", "ak_panel", root, {
        serialize: false,
        hideOnZoom: false,
        getMinHeight: () => widgetH(node),
        getHeight: () => widgetH(node),
        getValue: () => "",
        setValue: () => {},
      });
      domWidget.computeSize = (width) => [width || node.size[0], widgetH(node)];
      // options.serialize 已经给了，这里再钉一次 widget 上的同名标记：
      // 前端两个序列化分支分别读这两个位置，只给一个时某些版本会把它写进
      // widgets_values，导致下次加载时后面的控件值整体错位。
      domWidget.serialize = false;
      node._akDom = domWidget;

      node.resizable = true;
      const initW = Math.max(node.size?.[0] || 0, PANEL_W + DEF_MARGIN * 2);
      if (!node.size || node.size[0] < PANEL_W + DEF_MARGIN * 2) {
        node.setSize([initW, node.size?.[1] || 150]);
      }

      let panel = null;

      const after = () => {
        commit(node);
        panel?.refresh();
        fitNode(node);
        node.setDirtyCanvas(true, true);
      };

      const api = {
        getRows: () => rowsOf(node),
        getLoras: () => getLoraList(),
        // 触发词只用于界面上显示 ⚡，读的是模块级缓存，同步返回
        triggerOf: (name) => trigCache[name] || "",
        prefetchTriggers: (names, done) => {
          fetchTriggers(names, done);
        },
        getRandomOn: () => {
          const w = randomWidget(node);
          if (!w) return true;
          const v = w.value;
          return !(v === false || v === "false" || v === 0 || v === "0");
        },
        setRandomOn: (v) => {
          const w = randomWidget(node);
          if (w) w.value = !!v;
          after();
        },
        /** lora_data 解析失败信息：非空 = 只读期间（面板顶部显示错误条） */
        getParseError: () => (node._akParseErr ? String(node._akParseErr) : null),
        parseErrAcked: () => !!node._akParseErrAck,
        /** 「清空重填」：commit 空数组，恢复可编辑 */
        resetParseError: () => {
          const w = dataWidget(node);
          if (w) w.value = "[]";
          node._akParseErr = false;
          node._akParseErrAck = false;
          node._akRows = null; // 强制从（已清干净的）lora_data 重新读
          panel?.refresh();
          fitNode(node);
          node.setDirtyCanvas(true, true);
        },
        /** 「暂不处理」：保持只读（commit 不写回），只把提示条改成只读状态 */
        ackParseError: () => {
          node._akParseErrAck = true;
          panel?.refresh();
        },
        setRow: (i, patch) => {
          const row = rowsOf(node)[i];
          if (!row) return;
          if ("query" in patch || "count" in patch || "dirs" in patch || "files" in patch) {
            dropPick(row);
          }
          Object.assign(row, patch);
          commit(node);
        },
        moveRow: (from, to) => {
          const rows = rowsOf(node);
          if (from === to || from < 0 || from >= rows.length) return;
          const [row] = rows.splice(from, 1);
          rows.splice(Math.max(0, Math.min(rows.length, to)), 0, row);
          after();
        },
        setMode: (i, mode) => {
          const row = rowsOf(node)[i];
          if (!row) return;
          row.mode = mode === "random" ? "random" : "fixed";
          if (row.mode === "random" && (row.count == null || row.count === "")) row.count = "2";
          dropPick(row);
          // 注意：不删另一模式的字段，切回来时配置还在
          after();
        },
        toggleAll: () => {
          const rows = rowsOf(node);
          const allOn = rows.every((x) => x.on !== false);
          rows.forEach((x) => (x.on = !allOn));
          after();
        },
        removeRow: (i) => {
          const rows = rowsOf(node);
          rows.splice(i, 1);
          if (!rows.length) rows.push(blankRow());
          after();
        },
        roll: () => {
          const sw = seedWidget(node);
          if (sw) sw.value = (Number(sw.value) || 0) + 1;
          rowsOf(node).forEach(dropPick);
          after();
        },
        pickFile: async (i) => {
          const loras = await loraFiles();
          if (!loras.length) {
            alert("没能取到 LoRA 列表。请确认 models/loras 里有文件，或 ComfyUI 里有 LoraLoader 节点。");
            return;
          }
          const row = rowsOf(node)[i];
          openLoraPicker({
            loras,
            multi: false,
            initial: row?.lora ? [row.lora] : [],
            title: "选择 LoRA",
            onOk: ([name]) => {
              const rr = rowsOf(node)[i];
              if (!rr) return;
              rr.mode = "fixed";
              rr.lora = name;
              dropPick(rr);
              after();
            },
          });
        },
        pickDirs: async (i) => {
          const row = rowsOf(node)[i];
          if (!row) return;
          const loras = await loraFiles();
          if (!loras.length) {
            alert("没能取到 LoRA 列表。请确认 models/loras 里有文件，或 ComfyUI 里有 LoraLoader 节点。");
            return;
          }
          openScopePicker({
            loras,
            initialDirs: row.dirs || [],
            initialFiles: row.files || [],
            title: "抽卡范围",
            onOk: ({ dirs, files }) => {
              const rr = rowsOf(node)[i];
              if (!rr) return;
              if (dirs.length) rr.dirs = dirs;
              else delete rr.dirs;
              if (files.length) rr.files = files;
              else delete rr.files;
              dropPick(rr);
              after();
            },
          });
        },
        addFiles: async () => {
          const loras = await loraFiles();
          if (!loras.length) {
            alert("没能取到 LoRA 列表。请确认 models/loras 里有文件，或 ComfyUI 里有 LoraLoader 节点。");
            return;
          }
          openLoraPicker({
            loras,
            multi: true,
            title: "选择 LoRA",
            onOk: (names) => {
              if (!names.length) return;
              const rows = rowsOf(node);
              // 若当前只有一行空白固定行，先把它用掉
              const onlyBlank =
                rows.length === 1 && rows[0].mode === "fixed" && !rows[0].lora;
              const base = onlyBlank ? [] : rows;
              for (const n of names) {
                base.push({ on: true, mode: "fixed", lora: n, strength: 0.85 });
              }
              node._akRows = base;
              after();
            },
          });
        },
        addQuery: async () => {
          openQueryDialog({
            row: { count: "2" },
            loras: await loraFiles(),
            title: "新建查询行",
            onOk: (v) => {
              const rows = rowsOf(node);
              const onlyBlank =
                rows.length === 1 && rows[0].mode === "fixed" && !rows[0].lora;
              const row = {
                on: true,
                mode: "random",
                query: v.query,
                count: v.count,
                exclude: v.exclude || "",
                strength: 0.85,
              };
              if (v.dirs && v.dirs.length) row.dirs = v.dirs;
              if (v.files && v.files.length) row.files = v.files;
              node._akRows = onlyBlank ? [row] : [...rows, row];
              after();
            },
          });
        },
        editQuery: async (i) => {
          const row = rowsOf(node)[i];
          if (!row) return;
          openQueryDialog({
            row,
            loras: await loraFiles(),
            title: "编辑查询行",
            onOk: (v) => {
              const rr = rowsOf(node)[i];
              if (!rr) return;
              rr.mode = "random";
              rr.query = v.query;
              rr.count = v.count;
              if (v.exclude) rr.exclude = v.exclude;
              else delete rr.exclude;
              if (v.dirs && v.dirs.length) rr.dirs = v.dirs;
              else delete rr.dirs;
              if (v.files && v.files.length) rr.files = v.files;
              else delete rr.files;
              dropPick(rr);
              after();
            },
          });
        },
        /** 界面上的「实时命中数」 */
        previewCount: (row) => previewMatch(node, row),
        /**
         * 把这一轮抽到的结果固化成固定行（原地替换随机行）。
         * 「这轮抽得不错，就它了」——不用手工一个个重选。
         */
        lockRow: (i) => {
          const rows = rowsOf(node);
          const row = rows[i];
          const names = row?._pickedFull;
          if (!row || !Array.isArray(names) || !names.length) return;
          // 与面板/后端同语义："" / "abc" / null → 0.85，否则锁定出来的是 0 权重行
          const strength = rowWeight(row);
          // 锁定只是「这一轮的结果定下来」，不是把查询条件扔掉。
          // 不带上 query/count/dirs/files，之后再点「文本查询」得到的就是个空行，
          // 空行点确定会被校验拦住，看起来就像「转不回随机」。
          const keep = {};
          for (const k of ["query", "count", "exclude", "dirs", "files"]) {
            if (row[k] != null && row[k] !== "") keep[k] = row[k];
          }
          // trigger 单独处理：空串是「显式禁用注入」，不能被当成没填丢掉，
          // 否则锁定之后这一行的 LoRA 会又开始自动注入触发词。
          if (typeof row.trigger === "string") keep.trigger = row.trigger;
          rows.splice(
            i,
            1,
            ...names.map((n, k) => ({
              on: true,
              mode: "fixed",
              lora: String(n),
              strength, // rowWeight 保证是有限数
              // 抽到多个时只把条件挂到第一行，避免整排都是同一份查询词
              ...(k === 0 ? keep : {}),
            }))
          );
          after();
        },
        onResize: () => {
          domWidget.computeSize = (width) => [width || node.size[0], widgetH(node)];
          syncWidth(node);
        },
      };

      panel = createPanel(root, api);
      syncWidth(node);

      // 用户拖动节点右下角时，DOM 面板宽度要跟着节点走；同时不许拖得比面板还窄
      const onNodeResize = node.onResize;
      node.onResize = function () {
        const min = PANEL_W + domMargin(this) * 2;
        if (this.size && this.size[0] < min) {
          this.size[0] = min;
          if (arguments[0]) arguments[0][0] = min;
        }
        syncWidth(this);
        return onNodeResize?.apply(this, arguments);
      };

      // 初始尺寸
      setTimeout(() => {
        fitNode(node);
        node.setDirtyCanvas(true, true);
      }, 0);
      // 前端可能在稍后才补 control_after_generate
      setTimeout(() => {
        sweepHidden(node);
        fitNode(node);
        node.setDirtyCanvas(true, true);
      }, 260);

      node._akPanel = panel;
      node._akApi = api;
      return r;
    };

    const onConfigure = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function (info) {
      const r = onConfigure?.apply(this, arguments);
      const node = this;
      node._akRows = null; // 强制从 lora_data 重新读
      // 手改 JSON 时可能混进非对象（比如 ["流萤.safetensors"]）。
      // ES module 是严格模式，给字符串加属性会直接抛 TypeError，
      // 那样整个 onConfigure 中断，节点加载就废了 —— 先过滤掉。
      const raw = readRows(node);
      const sane = raw.filter((x) => x && typeof x === "object" && !Array.isArray(x));
      node._akRows = sane.length ? sane : [blankRow()];
      const rows = rowsOf(node);
      if (rows.length) {
        // 保证字段完整
        for (const row of rows) {
          // 手改 JSON 可能写成 "Random" / "RANDOM"，后端是 lower() 后比较的，
          // 前端这里也要按同一规则归一，否则界面会把它当固定行画
          row.mode = String(row.mode || "fixed").toLowerCase() === "random" ? "random" : "fixed";
          // 与 rowWeight / 面板显示同语义归一："" / "abc" / null → 0.85，显式 0 保留 0
          row.strength = rowWeight(row);
          // count 只有随机行才有意义，别给固定行也塞一个
          if (row.mode === "random" && (row.count == null || row.count === "")) row.count = "1";
          for (const k of ["dirs", "files"]) {
            if (typeof row[k] === "string") row[k] = [row[k]];
            if (Array.isArray(row[k])) row[k] = row[k].filter((x) => typeof x === "string" && x);
            if (!Array.isArray(row[k]) || !row[k].length) delete row[k];
          }
        }
      }
      // 有条目被剔除（手改 JSON 里混了字符串 / null / 数组）→ 顺手洗干净并写回 lora_data。
      // 不写回的话，lora_data 的条目数 > 面板行数：后端按「原始数组下标」回传 picks，
      // 前端按「过滤后的数组下标」取行，两边对不上，→N 就会贴错行甚至贴不上。
      // 只在真的剔除过时才写，正常数据不会被重新格式化（免得把 0.855 改成 0.86）。
      if (sane.length !== raw.length) commit(node);
      sweepHidden(node);
      setTimeout(() => {
        node._akPanel?.refresh();
        fitNode(node);
        node.setDirtyCanvas(true, true);
      }, 0);
      return r;
    };

    // 后端回传本轮抽到的结果 → 行尾显示 →N，悬停看具体名字
    const onExecuted = nodeType.prototype.onExecuted;
    nodeType.prototype.onExecuted = function (message) {
      const r = onExecuted?.apply(this, arguments);
      try {
        const raw = message?.ak_picks?.[0];
        if (raw) {
          const picks = JSON.parse(raw);
          const rows = rowsOf(this);
          const seen = new Set();
          const repaint = new Set(); // 0-based 行下标：→N 徽标 / ⚡ 标记需要更新的那些行
          for (const p of picks) {
            const row = rows[p.i - 1];
            // 执行期间用户可能删/插过行，下标会对不上。
            // 只认随机行 —— 否则会把抽卡结果贴到一个固定行上，
            // 接着「锁定本轮结果」就会莫名其妙多出一堆固定行。
            if (row && isRandomRow(row)) {
              const full = (p.names || []).map(String);
              // 全路径留着「锁定为固定行」用；显示只看文件名
              row._pickedFull = full;
              row._picked = full.map((n) => n.split(/[\\/]/).pop());
              seen.add(p.i);
              repaint.add(p.i - 1);
            }
          }
          // 这一轮没抽到的随机行（随机 OFF / 前一行把候选抽完了 / 被固定行占满）
          // 必须把上一轮的 →N 清掉，否则界面上还挂着旧结果，看着像这轮抽到了。
          // 节点每次执行都会带回完整的 picks，所以「不在 picks 里」= 这轮确实没有。
          rows.forEach((r, idx) => {
            if (r && isRandomRow(r) && !seen.has(idx + 1)) {
              dropPick(r);
              repaint.add(idx);
            }
          });
          // 局部刷新：只重画受影响随机行的 →N 徽标（固定行的 ⚡ 标记逻辑同走 _akPaint），
          // 不全量重建 —— 全量 refresh 会打断正在输入的查询框。
          // 面板不支持局部刷新、或某行 DOM 找不到时才回落全量。
          const panel = this._akPanel;
          let full = !panel?.paintPick;
          if (!full) {
            for (const idx of repaint) {
              if (!panel.paintPick(idx)) {
                full = true;
                break;
              }
            }
          }
          if (full) panel?.refresh();
          this.setDirtyCanvas(true, true);
        }
      } catch (e) {
        /* ignore */
      }
      return r;
    };

    const onRemoved = nodeType.prototype.onRemoved;
    nodeType.prototype.onRemoved = function () {
      closeAllPopups();
      return onRemoved?.apply(this, arguments);
    };
  },
});
