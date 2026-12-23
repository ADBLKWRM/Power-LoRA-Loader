/*
 * panel_ui.js — Power LoRA Loader 的纯 DOM 面板（不依赖 ComfyUI，可单独预览）
 *
 * 由 power_lora.js 挂到节点的 DOM widget 上；也供 preview2.html 本地调试。
 *
 * 面板结构：
 *   ┌ 表头：◉ 全部 | 🎲 随机 ON/OFF | ⟳ 换一批
 *   ├ 行 × N
 *   │   固定行：● 📄  文件名.safetensors                0.85  ✕
 *   │   随机行：● 🎲 [查询词输入框        ] ×[1-3] →2   0.90  ✕
 *   └ 底栏：＋ 添加 LoRA（可多选）        ＋ 查询行
 */

export const ROW_H = 28;
export const HEAD_H = 26;
export const FOOT_H = 28;
/** lora_data 解析失败提示条的高度（错误条显示时面板/节点要加高这一点） */
export const ERR_H = 30;

const CSS_ID = "ak-pl-style";

const CSS = `
:root{--ak-blue:#4a9eff;--ak-purple:#c49bff;--ak-line:#3d3d3d;
  --ak-fg:#dcdcdc;--ak-fg2:#e2e2e2;--ak-fg3:#eee;--ak-mut:#9a9a9a;--ak-dim:#7c7c7c;
  --ak-surf:#242424;--ak-surf2:#2a2a2a;--ak-surf3:#2c2c2c;--ak-surf4:#302a3b;--ak-surf5:#2f2f2f;
  --ak-in:#1c1c1c;--ak-in2:#1a1a1a;
  --ak-line2:#4a4a4a;--ak-line3:#454545;--ak-line4:#414141;
  --ak-hover:rgba(255,255,255,.055);--ak-hover2:#333;--ak-hover3:#3a3a3a;--ak-btn-h:#3d3d3d;
  --ak-dot:#3a3a3a;--ak-dot-line:#5f5f5f;--ak-knob:#9a9a9a;
  --ak-shadow:rgba(0,0,0,.6);}
/* 亮色主题：akApplyTheme() 探到 ComfyUI 亮色调色板时给 <html> 挂 ak-pl-light（见下方探测函数） */
:root.ak-pl-light{--ak-line:#c9c9c9;
  --ak-fg:#3b3b3b;--ak-fg2:#333;--ak-fg3:#1a1a1a;--ak-mut:#666;--ak-dim:#9a9a9a;
  --ak-surf:#fff;--ak-surf2:#fff;--ak-surf3:#f0f0f0;--ak-surf4:#ece5f5;--ak-surf5:#f5f5f5;
  --ak-in:#fff;--ak-in2:#fff;
  --ak-line2:#bdbdbd;--ak-line3:#c4c4c4;--ak-line4:#c4c4c4;
  --ak-hover:rgba(0,0,0,.05);--ak-hover2:#ececec;--ak-hover3:#e3e3e3;--ak-btn-h:#e0e0e0;
  --ak-dot:#c9c9c9;--ak-dot-line:#aaa;--ak-knob:#777;
  --ak-shadow:rgba(0,0,0,.18);}
.ak-pl{width:100%;display:flex;flex-direction:column;
  font-family:"Segoe UI","Microsoft YaHei",system-ui,sans-serif;
  font-size:12px;color:var(--ak-fg);user-select:none;overflow:hidden;}
.ak-pl button{font:inherit;color:inherit;background:none;border:none;padding:0;cursor:pointer;}
.ak-hd{height:26px;display:flex;align-items:center;gap:6px;padding:0 8px;flex:0 0 auto;}
.ak-grow{flex:1 1 auto;}
.ak-tag{height:19px;padding:0 8px;border-radius:10px;background:var(--ak-surf3);border:1px solid var(--ak-line);
  font-size:11px;color:var(--ak-mut);display:flex;align-items:center;gap:3px;white-space:nowrap;}
.ak-tag:hover{background:var(--ak-hover3);border-color:var(--ak-line2);}
.ak-tag.on{background:#3a2c52;border-color:#6d4fa0;color:#dcc7ff;}
.ak-rows{flex:0 0 auto;display:flex;flex-direction:column;}
.ak-row{height:28px;display:flex;align-items:center;gap:4px;padding:0 7px;border-radius:4px;
  touch-action:none;}
.ak-row:hover{background:var(--ak-hover);}
/* 长按待拖拽：淡紫底 + 内描边，提示"已经抓住了" */
.ak-row.ak-hold{background:rgba(196,155,255,.14);box-shadow:inset 0 0 0 1px rgba(196,155,255,.5);}
/* 拖动中的占位条（虚线槽），宽度由脚本内联 */
.ak-ph{flex:0 0 auto;border-radius:4px;border:1px dashed #7d5cb8;
  background:rgba(196,155,255,.10);pointer-events:none;}
/* 被拿起来的行：脱离面板浮在鼠标下面（变量都定义在 :root，离开 .ak-pl 不会丢） */
.ak-row.ak-dragging{box-sizing:border-box;pointer-events:none;opacity:.97;
  background:var(--ak-surf4);border-radius:5px;
  box-shadow:0 10px 28px var(--ak-shadow),0 0 0 1px #7d5cb8;
  font-family:"Segoe UI","Microsoft YaHei",system-ui,sans-serif;
  font-size:12px;color:var(--ak-fg);}
.ak-row.off .ak-name,.ak-row.off .ak-in{opacity:.5;}
.ak-row.off .ak-chip{opacity:.45;}
/* 左右滑动开关：轨道 + 滑块 */
.ak-dot{position:relative;box-sizing:border-box;width:28px;height:15px;border-radius:8px;
  flex:0 0 auto;margin-right:5px;padding:0;cursor:pointer;
  border:1px solid var(--ak-dot-line);background:var(--ak-dot);
  transition:background .16s ease,border-color .16s ease;}
.ak-dot::after{content:"";position:absolute;left:1px;top:1px;width:11px;height:11px;
  border-radius:50%;background:var(--ak-knob);
  transition:transform .16s ease,background .16s ease;}
.ak-dot:hover{border-color:var(--ak-mut);}
.ak-dot.on{background:var(--ak-blue);border-color:#8cc4ff;}
.ak-dot.on::after{transform:translateX(13px);background:#fff;}
.ak-row.rnd .ak-dot.on{background:var(--ak-purple);border-color:#e2d0ff;}
.ak-chip{width:22px;height:19px;border-radius:4px;display:flex;align-items:center;
  justify-content:center;font-size:11px;flex:0 0 auto;opacity:.85;color:var(--ak-fg);}
.ak-chip:hover{background:var(--ak-hover3);color:#fff;}
.ak-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  color:var(--ak-fg2);padding:0 2px;cursor:pointer;}
.ak-name.empty{color:var(--ak-dim);font-style:italic;}
.ak-name:hover{color:#9ecbff;}
/* 触发词徽章：只是一个提示，宽度固定，不挤占名字的省略号布局 */
.ak-trig{color:#ffcf5c;flex:0 0 auto;margin-right:3px;font-size:11px;}
.ak-in{height:20px;border:1px solid var(--ak-line4);border-radius:4px;background:var(--ak-in);color:var(--ak-fg3);
  padding:0 6px;font:inherit;outline:none;min-width:0;}
.ak-in:focus{border-color:#5a87bf;}
.ak-in.q{flex:1 1 auto;color:#e6d8ff;}
.ak-in.q::placeholder{color:#6f6a78;}
.ak-in.cnt{width:42px;text-align:center;padding:0 2px;color:#c8b0ff;}
.ak-in.w{width:46px;text-align:center;padding:0 2px;color:var(--ak-fg3);}
.ak-wgrp{display:flex;align-items:center;gap:1px;flex:0 0 auto;}
.ak-wbtn{width:14px;height:20px;border-radius:3px;color:var(--ak-mut);font-size:9px;
  display:flex;align-items:center;justify-content:center;flex:0 0 auto;}
.ak-wbtn:hover{background:var(--ak-hover3);color:#fff;}
.ak-wbtn:active{background:#54739b;color:#fff;}
.ak-in::-webkit-outer-spin-button,.ak-in::-webkit-inner-spin-button{-webkit-appearance:none;margin:0;}
.ak-del{width:18px;height:18px;border-radius:4px;color:var(--ak-mut);font-size:13px;line-height:1;
  display:flex;align-items:center;justify-content:center;flex:0 0 auto;}
.ak-del:hover{background:#5a2a2a;color:#ff9b9b;}
.ak-hit{font-size:10.5px;color:var(--ak-purple);flex:0 0 auto;opacity:.9;font-variant-numeric:tabular-nums;}
.ak-hit.bad{color:#e08a8a;}
/* 随机总开关关掉时，随机行整体变暗：一眼看出它们这轮不参与 */
.ak-row.rnd.muted{opacity:.5;}
.ak-row.rnd.muted .ak-in.q{color:#8c86a0;}
/* 随机行的"抽卡目录"按钮：没选=灰，选了=紫色并显示目录数 */
.ak-dirbtn{width:auto;min-width:22px;padding:0 3px;gap:1px;font-size:10px;}
.ak-dirbtn.on{background:#3a2c52;color:#dcc7ff;opacity:1;}
.ak-dirbtn:hover{background:var(--ak-hover3);color:#fff;}
.ak-dirsum{flex:1 1 auto;min-width:0;color:#cfc0ee;font-size:11.5px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-right:4px;}
.ak-dirsum.none{color:var(--ak-dim);}
.ak-it .cntx{margin-left:auto;color:var(--ak-mut);font-size:10.5px;flex:0 0 auto;}
.ak-ft{height:28px;display:flex;align-items:center;gap:10px;padding:0 10px;flex:0 0 auto;}
.ak-ft button{color:#8fbbff;font-size:11.5px;}
.ak-ft button:hover{color:#cfe3ff;}
.ak-ft .ak-sp{flex:1 1 auto;}
/* lora_data 解析失败的提示条（只读期间显示） */
.ak-errbar{display:flex;align-items:center;gap:8px;padding:6px 10px;margin:0 7px 4px;flex:0 0 auto;
  background:rgba(224,138,138,.12);border:1px solid #8a4a4a;border-radius:4px;
  color:#e8b0b0;font-size:11.5px;}
.ak-errbar button{color:#ffcf5c;white-space:nowrap;}
.ak-errbar button:hover{text-decoration:underline;}
.ak-errbar button[disabled]{opacity:.45;cursor:default;}

/* ---------- 弹出菜单 ---------- */
.ak-menu{position:fixed;z-index:100101;background:var(--ak-surf2);border:1px solid var(--ak-line2);border-radius:8px;
  padding:4px;box-shadow:0 10px 28px var(--ak-shadow);min-width:158px;}
.ak-menu div{padding:7px 10px;border-radius:5px;font-size:12px;cursor:pointer;color:var(--ak-fg);white-space:nowrap;}
.ak-menu div:hover{background:#3a4a63;}
.ak-menu div.danger{color:#e08a8a;}
.ak-menu div.danger:hover{background:#4a2a2a;}

/* ---------- 可拖动浮窗（不是遮罩弹窗：点外面不会关，也不会挡住整块画布） ---------- */
.ak-fw{position:fixed;z-index:100010;display:flex;flex-direction:column;
  max-height:86vh;max-width:calc(100vw - 8px);min-width:280px;
  background:var(--ak-surf);border:1px solid var(--ak-line2);border-radius:10px;
  box-shadow:0 18px 60px rgba(0,0,0,.7),0 0 0 1px rgba(0,0,0,.4);overflow:hidden;
  font-family:"Segoe UI","Microsoft YaHei",system-ui,sans-serif;font-size:12px;color:var(--ak-fg);}
.ak-fw-hd{height:34px;display:flex;align-items:center;gap:8px;padding:0 6px 0 10px;
  background:var(--ak-surf5);border-bottom:1px solid var(--ak-line);flex:0 0 auto;
  cursor:move;user-select:none;touch-action:none;}
.ak-fw-hd:active{cursor:grabbing;}
.ak-fw-grip{color:var(--ak-dim);font-size:13px;letter-spacing:1px;flex:0 0 auto;}
.ak-fw-t{font-size:12.5px;color:var(--ak-fg3);font-weight:600;white-space:nowrap;
  overflow:hidden;text-overflow:ellipsis;}
.ak-fw-n{color:var(--ak-mut);font-size:11px;white-space:nowrap;flex:0 0 auto;}
.ak-fw-x{width:22px;height:22px;border-radius:5px;color:var(--ak-mut);font-size:13px;flex:0 0 auto;
  display:flex;align-items:center;justify-content:center;cursor:pointer;background:none;border:none;}
.ak-fw-x:hover{background:#5a2a2a;color:#ff9b9b;}
.ak-fw-body{display:flex;flex-direction:column;min-height:0;flex:1 1 auto;}
.ak-box-tb{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid var(--ak-line);
  flex:0 0 auto;}
.ak-box-tb input[type=text]{flex:1;padding:8px 10px;background:var(--ak-in2);border:1px solid var(--ak-line3);
  border-radius:6px;color:var(--ak-fg3);outline:none;font:inherit;font-size:13px;}
.ak-box-tb input[type=text]:focus{border-color:#5a87bf;}
.ak-btn{padding:7px 14px;border-radius:6px;cursor:pointer;font:inherit;font-size:12px;
  background:var(--ak-hover2);border:1px solid var(--ak-line2);color:var(--ak-fg);white-space:nowrap;}
.ak-btn:hover{background:var(--ak-btn-h);}
.ak-btn.pri{background:#3b5f8a;border-color:#5a87bf;color:#eaf2ff;}
.ak-btn.pri:hover{background:#456f9f;}
.ak-list{overflow:auto;padding:4px 6px;flex:1;min-height:120px;max-height:60vh;}
.ak-it{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:5px;cursor:pointer;font-size:12px;}
.ak-it:hover{background:var(--ak-hover2);}
.ak-it.sel{background:rgba(74,158,255,.12);}
.ak-it.sel:hover{background:rgba(74,158,255,.2);}
/* 被已选目录「顺带包含」的文件：变暗 + ⊂，不算显式选中 */
.ak-it.inc{opacity:.55;}
.ak-it.inc .cb{color:#8fb6d8;font-size:11px;}
.ak-it .cb{width:13px;height:13px;border:1px solid var(--ak-dot-line);border-radius:3px;background:var(--ak-in);
  flex:0 0 auto;display:flex;align-items:center;justify-content:center;font-size:10px;color:#0d0d0d;}
.ak-it.sel .cb{background:#4a9eff;border-color:#7fb8ff;}
.ak-it .dir{color:var(--ak-dim);}
.ak-it .base{color:var(--ak-fg2);}
.ak-it .mark{margin-left:auto;font-size:10.5px;color:#6f9;opacity:.75;}
.ak-empty{padding:16px;color:var(--ak-dim);font-size:12px;}
.ak-box-ft{display:flex;align-items:center;gap:8px;padding:10px 14px;border-top:1px solid var(--ak-line);}
.ak-box-ft .sel{color:var(--ak-mut);font-size:11.5px;}
.ak-box-ft .grow{flex:1 1 auto;}
.ak-qtip{color:var(--ak-dim);font-size:11px;line-height:1.6;}
.ak-qrow{display:flex;align-items:center;gap:8px;padding:5px 14px;}
.ak-qrow .lb{color:var(--ak-mut);font-size:11.5px;white-space:nowrap;min-width:52px;}
.ak-qrow input{flex:1;padding:7px 9px;background:var(--ak-in2);border:1px solid var(--ak-line3);border-radius:6px;
  color:var(--ak-fg3);outline:none;font:inherit;font-size:12.5px;}
.ak-qrow input:focus{border-color:#8d66c8;}
`;

export function injectCSS() {
  if (!document.getElementById(CSS_ID)) {
    const s = document.createElement("style");
    s.id = CSS_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }
  akApplyTheme();
}

/* ------------------------------------------------------------ 主题探测 */

let themeWatched = false;

/**
 * ComfyUI（1.5x 前端，本机 comfyui_frontend_package 1.58.5 实测）没有 .light / data-theme
 * 这类稳定类名，它走「调色板」机制：loadColorPalette() 把 --background/--foreground 等
 * 主题变量以行内样式写到 <html> 上，applyPaletteTheme() 同时把 html 的 colorScheme 置成
 * light / dark（亮色调色板带 light_theme:true，如内置 "Light"）。
 * 所以最可靠的探测 = <html> 的计算样式 colorScheme；拿不到就退回 --background /
 * 老版 --bg-color 的亮度判断。什么都探不到 → 保持暗色（无回归）。
 */
function akIsLightTheme() {
  try {
    const de = document.documentElement;
    const cs = String(getComputedStyle(de).colorScheme || "").toLowerCase();
    if (cs) {
      if (cs.includes("dark")) return false;
      if (cs.includes("light")) return true;
    }
    const v =
      getComputedStyle(de).getPropertyValue("--background") ||
      getComputedStyle(de).getPropertyValue("--bg-color") ||
      "";
    const m = /#([0-9a-f]{3}|[0-9a-f]{6})\b/i.exec(v);
    if (!m) return false;
    let h = m[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    // Rec.709 相对亮度，> 0.55 算亮色
    const lum =
      (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    return lum > 0.55;
  } catch {
    return false;
  }
}

function akApplyTheme() {
  try {
    document.documentElement.classList.toggle("ak-pl-light", akIsLightTheme());
  } catch {
    /* 探测失败保持现状（暗色兜底） */
  }
  if (!themeWatched) {
    themeWatched = true;
    try {
      // 切调色板 = 重写 <html> 的行内 style，变了就重探一次
      new MutationObserver(akApplyTheme).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["style"],
      });
    } catch {
      /* observer 不可用就只剩一次性探测，也不比现状差 */
    }
  }
}

/**
 * 面板总高度 = 表头 + 行 × N + 底栏。
 * 以前多算了 2×PAD：`.ak-pl` 本身没有 padding，那 4px 只会变成节点底部的一条空白。
 * extra：lora_data 错误提示条之类额外占位。
 */
export function panelHeight(nRows, extra = 0) {
  return HEAD_H + nRows * ROW_H + FOOT_H + extra;
}

/**
 * 浮窗栈：后打开的在栈顶。
 * Esc 只关最顶层那个，否则「查询浮窗里再开目录选择器」按 Esc 会把两层一起关掉。
 *
 * 每个浮窗都是「有主」的：openQueryDialog → openScopePicker 时后者把前者记成 parent，
 * 关父窗会级联关掉子窗；同一个 key 再开一次会先销毁旧的（否则点两下按钮就叠出两个窗）。
 * 所有 document 级监听都登记在 onDispose 里，销毁时统一摘掉 —— 以前删节点只 remove DOM，
 * 每删一次就漏一个 keydown 监听。
 */
const floatStack = [];
const floatByKey = new Map();

/** 关掉所有浮层（删节点 / 切页面时用） */
export function closeAllPopups() {
  closeMenu();
  // 反序销毁：先子后父，父窗 destroy 时不会再去碰已经没了的孩子
  for (const h of [...floatStack].reverse()) h.destroy();
  floatStack.length = 0;
  floatByKey.clear();
  document.querySelectorAll(".ak-fw, .ak-ov").forEach((n) => n.remove());
}

/* ------------------------------------------------------------ 可拖动浮窗 */

const floatPos = {}; // key -> {left, top}，记住上次拖到哪

const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function makeFloat(key, width, parent = null) {
  // 同一个 key 重复打开：先拆掉旧的，连带它派生的子窗
  floatByKey.get(key)?.destroy();

  const win = el("div", "ak-fw");
  win.style.width = width + "px";

  const hd = el("div", "ak-fw-hd");
  const grip = el("span", "ak-fw-grip", "⠿");
  const title = el("span", "ak-fw-t", "");
  const note = el("span", "ak-fw-n", "");
  const grow = el("span", "ak-grow");
  const btnX = el("button", "ak-fw-x", "✕");
  btnX.title = "关闭（Esc）";
  hd.append(grip, title, note, grow, btnX);

  const body = el("div", "ak-fw-body");
  win.append(hd, body);
  document.body.appendChild(win);

  const disposes = new Set();
  let dead = false;

  const handle = {
    el: win,
    body,
    hd,
    parent,
    setTitle: (t) => (title.textContent = t),
    setNote: (t) => (note.textContent = t || ""),
    isTop: () => floatStack[floatStack.length - 1] === handle,
    /** 登记销毁回调（摘 document 监听之类），返回取消函数 */
    onDispose: (fn) => {
      disposes.add(fn);
      return () => disposes.delete(fn);
    },
    destroy,
    close: destroy,
    onClose: (fn) => {
      btnX.onclick = fn;
    },
    place,
  };

  function destroy() {
    if (dead) return;
    dead = true;
    // 先级联收掉由本窗派生的子浮窗，避免留下没人管的孤儿窗
    for (const h of [...floatByKey.values()]) {
      if (h !== handle && h.parent === handle) h.destroy();
    }
    const i = floatStack.indexOf(handle);
    if (i >= 0) floatStack.splice(i, 1);
    if (floatByKey.get(key) === handle) floatByKey.delete(key);
    for (const fn of disposes) {
      try {
        fn();
      } catch (e) {
        /* 单个清理失败不该拖垮其它 */
      }
    }
    disposes.clear();
    win.remove();
  }

  floatStack.push(handle);
  floatByKey.set(key, handle);
  // 浮窗永远压在被拖动的行（100000）之上，否则拖一行会把选择器盖住
  win.style.zIndex = String(100010 + floatStack.length);

  let drag = null;

  hd.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    const r = win.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    try {
      hd.setPointerCapture(e.pointerId);
    } catch {
      /* 合成事件拿不到 pointerId，忽略 */
    }
    e.preventDefault();
  });

  hd.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const r = win.getBoundingClientRect();
    win.style.left =
      clampNum(e.clientX - drag.dx, 4, Math.max(4, innerWidth - r.width - 4)) + "px";
    win.style.top =
      clampNum(e.clientY - drag.dy, 4, Math.max(4, innerHeight - 40)) + "px";
  });

  const endDrag = () => {
    if (!drag) return;
    drag = null;
    const r = win.getBoundingClientRect();
    floatPos[key] = { left: r.left, top: r.top };
  };
  hd.addEventListener("pointerup", endDrag);
  hd.addEventListener("pointercancel", endDrag);

  function place() {
    const r = win.getBoundingClientRect();
    const p = floatPos[key];
    let left = p ? p.left : (innerWidth - r.width) / 2;
    let top = p ? p.top : Math.max(36, (innerHeight - r.height) / 2);
    left = clampNum(left, 4, Math.max(4, innerWidth - r.width - 4));
    top = clampNum(top, 4, Math.max(4, innerHeight - r.height - 4));
    win.style.left = left + "px";
    win.style.top = top + "px";
  }

  return handle;
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

/** 输入框里的按键不要漏给画布（否则会被当成快捷键） */
function isolateKeys(input) {
  input.addEventListener("keydown", (e) => e.stopPropagation());
  input.addEventListener("keyup", (e) => e.stopPropagation());
}

/** 把「抽几个」归一化：只接受 2 / 1-3 / 1~3 / 1至3，其它一律回落到 1 */
function normCount(raw) {
  const s = String(raw == null ? "" : raw).trim().replace(/\s+/g, "");
  // 0 也要抬到 1：后端 _parse_count 会 max(1, ...)，界面若留个 0 会跟实际不符
  if (/^\d+$/.test(s)) return String(Math.max(1, +s));
  const m = /^(\d+)[-~至](\d+)$/.exec(s);
  if (m) {
    const a = Math.max(1, Math.min(+m[1], +m[2]));
    const b = Math.max(1, Math.max(+m[1], +m[2]));
    return a === b ? String(a) : a + "-" + b;
  }
  return "1";
}

/* ------------------------------------------------------------ 行渲染 */

/**
 * 行权重 —— 必须和后端 `_row_weight()` 完全同语义：
 * 缺字段 / null / 空串 / 非数字 / NaN 一律回落到 0.85，**只有显式 0 才是不加载**。
 *
 * 以前这里写的是 `Number(row.strength ?? 0.85)`：
 *   · `"abc"` → NaN → NaN.toFixed(2) 得到字符串 "NaN"，界面上就显示 NaN，
 *     而后端其实按 0.85 加载 —— 看着像"没加载"，实际加载了；
 *   · `""` → 0 → 被当成"这行不加载"，后端却按 0.85 打上补丁。
 */
export function rowWeight(row, dflt = 0.85) {
  const raw = row ? row.strength : undefined;
  if (raw == null) return dflt;
  if (typeof raw === "string" && !raw.trim()) return dflt;
  const v = Number(raw);
  return Number.isFinite(v) ? v : dflt;
}

/** 显示用的短名：去掉目录和扩展名（不只认 .safetensors，.pt/.ckpt 也常见） */
function shortName(p) {
  const s = String(p || "").split(/[\\/]/).pop();
  return s.replace(/\.(safetensors|ckpt|pt|pth|bin)$/i, "");
}

function dirOf(p) {
  const parts = String(p || "").split(/[\\/]/);
  parts.pop();
  return parts.join("/");
}

function buildRow(api, row, i, randomOn = true) {
  const isRnd = row.mode === "random";
  const r = el("div", "ak-row" + (isRnd ? " rnd" : "") + (row.on === false ? " off" : ""));

  // 随机行右侧的小徽标：有上轮结果就显示 →N，否则显示实时命中数 ≈N
  let paintBadge = () => {};
  // onExecuted 局部刷新入口：随机分支重画 →N 徽标；固定分支会覆盖成 paintName（⚡ 触发词标记）
  r._akPaint = () => paintBadge();

  // 改了查询条件 → 上一轮的 →N 就不作数了，立刻抹掉，免得误导
  const clearPicked = () => {
    delete row._picked;
    delete row._pickedFull;
    paintBadge();
  };

  // 圆点：启用 / 停用
  const dot = el("button", "ak-dot" + (row.on !== false ? " on" : ""));
  dot.title = row.on !== false ? "已启用（点击停用）" : "已停用（点击启用）";
  dot.onclick = (e) => {
    e.stopPropagation();
    row.on = !(row.on !== false);
    dot.classList.toggle("on", row.on);
    r.classList.toggle("off", !row.on);
    dot.title = row.on ? "已启用（点击停用）" : "已停用（点击启用）";
    api.setRow(i, { on: row.on });
    // setRow 只写数据不重绘，行尾的「→N / ≈N」得自己刷一下，
    // 否则停用再启用之后那块徽标会一直空着，直到下一次整表重绘
    paintBadge();
  };
  r.appendChild(dot);

  // 模式徽章：点开菜单
  const chip = el("button", "ak-chip", isRnd ? "🎲" : "📄");
  chip.title = isRnd ? "随机行（点击切换类型）" : "固定行（点击切换类型）";
  chip.onclick = (e) => {
    e.stopPropagation();
    openModeMenu(e.currentTarget, {
      canLock: isRnd && Array.isArray(row._pickedFull) && row._pickedFull.length > 0,
      // 转模式要等对话框确认后才生效：先 setMode 再弹窗，用户点取消就会留下
      // 一个「已经是随机行、但查询词是空的」状态，执行时直接报没填查询词。
      // pickFile / editQuery 的 onOk 里都已经设过 mode 了，这里不用抢跑。
      onFixed: () => {
        api.pickFile(i);
      },
      onRandom: () => {
        api.editQuery(i);
      },
      onLock: () => api.lockRow?.(i),
      onDelete: () => api.removeRow(i),
    });
  };
  r.appendChild(chip);

  if (isRnd) {
    // 抽卡范围：可以只选文件夹，也可以精确挑几个 LoRA，两者叠加
    const dirs = Array.isArray(row.dirs) ? row.dirs.filter(Boolean) : [];
    const picks = Array.isArray(row.files) ? row.files.filter(Boolean) : [];
    const nScope = dirs.length + picks.length;
    // 只挑了具体文件时显示 📄N，别让人以为选的是整个目录
    const scopeLabel = !nScope
      ? "📁"
      : dirs.length
        ? "📁" + (dirs.length + picks.length)
        : "📄" + picks.length;
    const db = el("button", "ak-chip ak-dirbtn" + (nScope ? " on" : ""), scopeLabel);
    db.title = nScope
      ? "抽卡范围（目录含子目录 + 单独挑的文件）：\n" +
        [...dirs.map((d) => "📁 " + d), ...picks.map((f) => "📄 " + shortName(f))].join("\n") +
        "\n点击修改"
      : "点击选择抽卡范围：可以勾文件夹，也可以勾具体 LoRA；查询词可留空";
    db.onclick = (e) => {
      e.stopPropagation();
      api.pickDirs(i);
    };
    r.appendChild(db);

    const q = el("input", "ak-in q");
    q.type = "text";
    q.value = row.query || "";
    q.placeholder = nScope
      ? "可留空 = 抽所选范围里的全部"
      : "查询词：流萤|卡提希娅（输入即生效）";
    q.title = [
      "支持文件名 / 合集目录名，中文、拼音、模糊子序列都能命中；多个关键词用 | 隔开",
      row.exclude ? "排除词：" + row.exclude : "",
      nScope
        ? "范围：" +
          [...dirs.map((d) => "📁 " + d), ...picks.map((f) => "📄 " + shortName(f))].join("；")
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    // 实时命中数：改一个字就问一次后端（防抖 260ms），
    // 免得「查询词写错了却要跑一次才知道」。
    let live = null;
    let seq = 0;
    let timer = 0;
    const askPreview = async () => {
      // 定时器可能在面板重绘之后才响：这一行早就不在 DOM 里了，
      // 别再为一个已经消失的行发请求（连续几次重绘会攒下一串）。
      if (!badge.isConnected) return;
      const my = ++seq;
      const res = await api.previewCount?.(row);
      if (my !== seq || !badge.isConnected) return;
      live = res;
      paintBadge();
    };
    const schedule = () => {
      clearTimeout(timer);
      // 立即作废在途响应：慢回来的旧结果不能盖掉新查询词的结果
      ++seq;
      live = null;
      paintBadge();
      if (!randomOn || row.on === false) return;
      // 行尾已经在显示「→N」（上一轮抽到的），没必要再问一次命中数 ——
      // 否则每执行完一次，整表的随机行都会各发一个请求
      if (Array.isArray(row._picked) && row._picked.length) return;
      timer = setTimeout(askPreview, 260);
    };

    const push = () => {
      clearPicked();
      api.setRow(i, { query: q.value });
      schedule();
    };
    q.addEventListener("input", push);
    q.addEventListener("change", push);
    // Esc 还原：push() 在 input 时已把键入内容写回 row.query，所以「还原」必须用
    // focusin 时的快照，而不是当时的 row.query（否则 Esc 等于没按）
    let snapQ = q.value;
    q.addEventListener("focusin", () => (snapQ = q.value));
    q.addEventListener("keydown", (e) => {
      e.stopPropagation();
      // 回车只是收起输入框（内容早就实时写回了），不再弹窗
      if (e.key === "Enter") q.blur();
      else if (e.key === "Escape") {
        q.value = snapQ;
        api.setRow(i, { query: snapQ });
        schedule();
        q.blur();
      }
    });
    q.addEventListener("keyup", (e) => e.stopPropagation());
    r.appendChild(q);

    const c = el("input", "ak-in cnt");
    c.type = "text";
    c.value = row.count != null && row.count !== "" ? String(row.count) : "1";
    c.placeholder = "1";
    c.title = "抽几个：2 = 固定 2 个；1-3 = 每次在 1~3 之间随机";
    const pushC = () => {
      const v = normCount(c.value);
      if (v !== c.value) c.value = v;
      clearPicked();
      api.setRow(i, { count: v });
    };
    c.addEventListener("input", () => {
      clearPicked();
      api.setRow(i, { count: c.value.trim() || "1" });
    });
    c.addEventListener("change", pushC);
    // 与查询框一致的 Esc 还原：focusin 快照，Escape 恢复并同步回数据
    let snapC = c.value;
    c.addEventListener("focusin", () => (snapC = c.value));
    c.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        c.value = snapC;
        api.setRow(i, { count: snapC });
        c.blur();
      }
    });
    isolateKeys(c);
    r.appendChild(c);

    // →N：上一轮抽到的个数；≈N：当前条件的命中数；⚠0：一个都抽不到
    const badge = el("span", "ak-hit");
    badge.hidden = true;
    paintBadge = () => {
      if (row.on === false) {
        badge.hidden = true;
        return;
      }
      const picked = Array.isArray(row._picked) ? row._picked : [];
      if (picked.length && randomOn) {
        badge.hidden = false;
        badge.textContent = "→" + picked.length;
        badge.classList.remove("bad");
        badge.title =
          "上轮抽到（共 " + picked.length + " 个）：\n" +
          picked.join("\n") +
          "\n\n点 🎲 徽章 →「锁定本轮结果」可转成固定行";
        return;
      }
      if (live && typeof live.count === "number") {
        badge.hidden = false;
        badge.textContent = (live.count ? "≈" : "⚠") + live.count;
        badge.classList.toggle("bad", !live.count);
        const sample = Array.isArray(live.sample) ? live.sample : [];
        badge.title = live.count
          ? "当前条件下会抽到 " + live.count + " 个：\n" + sample.join("\n") +
            (live.count > sample.length ? "\n…" : "")
          : "当前条件下 0 个命中：检查关键词拼写，或换个抽卡范围";
        return;
      }
      badge.hidden = true;
    };
    r.appendChild(badge);
    schedule();
  } else {
    // 触发词：手填优先；trigger 是空串表示这一行关掉了注入（和「没填」不是一回事）
    const name = el("div", "ak-name" + (row.lora ? "" : " empty"));
    // ⚡ 触发词标记 + 名字可重画（onExecuted 的局部刷新会用到）
    const paintName = () => {
      let trig = row.lora && typeof api.triggerOf === "function" ? api.triggerOf(row.lora) : "";
      let trigNote = trig ? "（自动识别）" : "";
      if (row.lora && typeof row.trigger === "string") {
        if (row.trigger) {
          trig = row.trigger;
          trigNote = "（手填）";
        } else {
          trig = "";
          trigNote = "";
        }
      }
      name.className = "ak-name" + (row.lora ? "" : " empty");
      name.textContent = "";
      if (trig) {
        name.appendChild(el("span", "ak-trig", "⚡"));
        name.appendChild(document.createTextNode(row.lora));
      } else {
        name.textContent = row.lora ? row.lora : "（点击选择 LoRA 文件）";
      }
      if (!row.lora) {
        name.title = "点击选择 LoRA 文件";
      } else if (typeof row.trigger === "string" && !row.trigger) {
        name.title = row.lora + "\n触发词注入：已关闭（这一行不会往提示词里加词）\n点击更换";
      } else {
        name.title =
          row.lora +
          (trig ? `\n⚡ 触发词：${trig}${trigNote}（提交时自动加到正向提示词）`
                : "\n未识别到触发词，这一行不会注入") +
          "\n点击更换";
      }
    };
    paintName();
    name.onclick = () => api.pickFile(i);
    r.appendChild(name);
    r._akPaint = paintName;
  }

  // 权重：◀ [0.85] ▶  左右按钮默认 ±0.1（按住 Shift 微调 ±0.01）
  const wgrp = el("div", "ak-wgrp");
  const wDec = el("button", "ak-wbtn", "◀");
  const wInc = el("button", "ak-wbtn", "▶");
  const w = el("input", "ak-in w");
  w.type = "number";
  w.step = "0.05";
  w.min = "-20";
  w.max = "20";
  w.value = rowWeight(row).toFixed(2);
  w.title = "权重（可直接输入；↑↓ 微调）";

  const curW = () => rowWeight(api.getRows()[i]);
  const setW = (v) => {
    if (!isFinite(v)) v = 0;
    v = Math.max(-20, Math.min(20, Math.round(v * 100) / 100));
    api.setRow(i, { strength: v });
    w.value = v.toFixed(2);
  };

  wDec.title = "减 0.1（Shift = 减 0.01）";
  wDec.onclick = (e) => {
    e.stopPropagation();
    setW(curW() - (e.shiftKey ? 0.01 : 0.1));
  };
  wInc.title = "加 0.1（Shift = 加 0.01）";
  wInc.onclick = (e) => {
    e.stopPropagation();
    setW(curW() + (e.shiftKey ? 0.01 : 0.1));
  };

  const pushW = () => {
    // 清空 / 输入非法字符 → 回落 0.85，而不是 0。
    // 以前这里非数字一律当 0，等于「把输入框清空」就把这一行悄悄停掉了。
    const v = Math.max(-20, Math.min(20, Math.round(rowWeight({ strength: w.value }) * 100) / 100));
    api.setRow(i, { strength: v });
  };
  w.addEventListener("change", () => {
    pushW();
    w.value = rowWeight(api.getRows()[i]).toFixed(2);
  });
  isolateKeys(w);

  wgrp.append(wDec, w, wInc);
  r.appendChild(wgrp);

  // 删除
  const del = el("button", "ak-del", "✕");
  del.title = "删除这一行";
  del.onclick = (e) => {
    e.stopPropagation();
    api.removeRow(i);
  };
  r.appendChild(del);

  return r;
}

/* ------------------------------------------------------------ 模式菜单 */

let menuEl = null;
let menuOff = null;

function closeMenu() {
  if (menuOff) {
    document.removeEventListener("pointerdown", menuOff, true);
    menuOff = null;
  }
  if (menuEl) {
    menuEl.remove();
    menuEl = null;
  }
}

function openModeMenu(anchor, opt) {
  closeMenu();
  const m = el("div", "ak-menu");
  const mk = (label, fn, danger) => {
    const d = el("div", danger ? "danger" : "", label);
    d.onclick = () => {
      closeMenu();
      fn();
    };
    return d;
  };
  m.append(
    mk("📄 固定文件（必定连接）", opt.onFixed),
    mk("🎲 文本查询（随机抽）", opt.onRandom)
  );
  // 本轮抽到过东西才有「锁定」——锁了就把随机行换成对应的固定行
  if (opt.canLock) m.append(mk("🔒 锁定本轮结果（转固定）", opt.onLock));
  m.append(mk("✕ 删除此行", opt.onDelete, true));
  document.body.appendChild(m);

  const rc = anchor.getBoundingClientRect();
  // 窗口很窄时 innerWidth-190 可能 < 0，再 clamp 一次免得菜单飘到屏幕外
  m.style.left = Math.max(4, Math.min(rc.left, window.innerWidth - 190)) + "px";
  m.style.top = Math.max(4, Math.min(rc.bottom + 4, window.innerHeight - 120)) + "px";
  menuEl = m;

  menuOff = (e) => {
    if (!m.contains(e.target)) closeMenu();
  };
  // 延后一拍再挂，避免「打开菜单的那次 pointerdown」立刻把菜单关掉
  setTimeout(() => {
    if (menuEl === m) document.addEventListener("pointerdown", menuOff, true);
  }, 0);
}

/* ------------------------------------------------------------ 面板 */

export function createPanel(root, api) {
  injectCSS();
  root.classList.add("ak-pl");
  root.style.height = panelHeight(api.getRows().length) + "px";
  /** 与 api.getRows() 对齐的行 DOM（refresh 时重建）；paintPick 局部刷新用 */
  let rowEls = [];

  const hd = el("div", "ak-hd");
  const bAll = el("button", "ak-tag", "◉ 全部");
  bAll.title = "一键全开 / 全关所有行";
  bAll.onclick = () => api.toggleAll();

  const grow = el("div", "ak-grow");

  const bRnd = el("button", "ak-tag");
  bRnd.onclick = () => api.setRandomOn(!api.getRandomOn());

  const bRoll = el("button", "ak-tag", "⟳ 换一批");
  bRoll.title = "seed +1，重新抽随机行";
  bRoll.onclick = () => api.roll();

  hd.append(bAll, grow, bRnd, bRoll);

  // lora_data 解析失败提示条（只读期间显示；api 没提供相关方法时永远隐藏）
  const errBar = el("div", "ak-errbar");
  errBar.style.display = "none";
  const errText = el("span", "ak-grow", "");
  const bErrReset = el("button", "", "清空重填");
  bErrReset.title = "丢弃当前 lora_data 内容，从空列表重新开始（可编辑）";
  bErrReset.onclick = () => api.resetParseError?.();
  const bErrAck = el("button", "", "暂不处理");
  bErrAck.title = "先保持原样（期间面板只读：编辑不会写回 lora_data）";
  bErrAck.onclick = () => api.ackParseError?.();
  errBar.append(errText, bErrReset, bErrAck);

  const rowsBox = el("div", "ak-rows");

  const ft = el("div", "ak-ft");
  const bAdd = el("button", "", "＋ 添加 LoRA");
  bAdd.title = "从列表里多选，一次加多行（Ctrl / Shift 可范围选）";
  bAdd.onclick = () => api.addFiles();
  const sp = el("div", "ak-sp");
  const bAddQ = el("button", "", "＋ 查询行");
  bAddQ.title = "加一行文本查询（随机抽）";
  bAddQ.onclick = () => api.addQuery();
  ft.append(bAdd, sp, bAddQ);

  root.append(hd, rowsBox, ft);

  /* ------------------------------------------------ 长按拖动排序
   * 按住某一行 340ms（期间位移 < 6px）→ 这一行被"拿起来"：
   *   · 原位置留一条虚线占位
   *   · 行本身 fixed 定位跟着鼠标走（ComfyUI 画布可能有缩放，按 rect/offset 的比例补 scale）
   *   · 占位条随鼠标上下移动，松手时按占位条的位置重排数据
   * 长按不移动直接松手 = 什么也不做（普通点击照常工作）。
   */
  const LONG_PRESS_MS = 340;
  const HOLD_TOL = 6;
  let hold = null;
  let drag = null;

  // 拖动结束后紧跟的那次 click 要吃掉（否则会误触"选文件"/"切模式"）
  const swallowClick = (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
  };
  function swallowNextClick(ms = 140) {
    document.addEventListener("click", swallowClick, true);
    setTimeout(() => document.removeEventListener("click", swallowClick, true), ms);
  }

  function holdCleanup() {
    if (!hold) return;
    clearTimeout(hold.timer);
    clearTimeout(hold.hlTimer);
    window.removeEventListener("pointermove", onHoldMove, true);
    window.removeEventListener("pointerup", onHoldCancel, true);
    window.removeEventListener("pointercancel", onHoldCancel, true);
    hold.el?.classList.remove("ak-hold");
    hold = null;
  }

  function onHoldMove(ev) {
    if (!hold) return;
    hold.x = ev.clientX;
    hold.y = ev.clientY;
    if (Math.abs(ev.clientX - hold.sx) > HOLD_TOL || Math.abs(ev.clientY - hold.sy) > HOLD_TOL) {
      holdCleanup(); // 手指/鼠标先动了 → 当成普通点击或选文字
    }
  }

  function onHoldCancel() {
    holdCleanup();
  }

  function startHold(rowEl, ev, fromButton = false) {
    holdCleanup();
    hold = {
      el: rowEl,
      sx: ev.clientX,
      sy: ev.clientY,
      x: ev.clientX,
      y: ev.clientY,
      timer: setTimeout(() => {
        const h = hold;
        if (!h) return;
        holdCleanup();
        beginDrag(h.el, h.x, h.y);
      }, LONG_PRESS_MS),
    };
    if (fromButton) {
      // 按钮上按一下就想点，不该立刻闪紫；真按住不动再给反馈
      hold.hlTimer = setTimeout(() => {
        if (hold) rowEl.classList.add("ak-hold");
      }, 150);
    } else {
      rowEl.classList.add("ak-hold");
    }
    window.addEventListener("pointermove", onHoldMove, true);
    window.addEventListener("pointerup", onHoldCancel, true);
    window.addEventListener("pointercancel", onHoldCancel, true);
  }

  const blockDragStart = (ev) => ev.preventDefault();

  function stopDragListeners() {
    window.removeEventListener("pointermove", onDragMove, true);
    window.removeEventListener("pointerup", onDragEnd, true);
    window.removeEventListener("pointercancel", onDragEnd, true);
    document.removeEventListener("dragstart", blockDragStart, true);
  }

  function beginDrag(rowEl, x, y) {
    const rect = rowEl.getBoundingClientRect();
    if (!rect.width || !rowEl.parentElement) return;
    // 拖动期间的几何缓存：move 里只按这份数据算占位槽，不再每帧遍历行调 getBoundingClientRect
    const boxRect = rowsBox.getBoundingClientRect();
    if (document.activeElement && rowEl.contains(document.activeElement)) {
      document.activeElement.blur(); // 别让输入框抢着光标
    }
    // 画布缩放：rect 是缩放后的屏幕尺寸，offsetWidth 是布局尺寸
    const scale = rect.width / (rowEl.offsetWidth || rect.width) || 1;

    const ph = el("div", "ak-ph");
    // 占位条高度 = 被拖行的「缩放后视觉高度」换算回布局高度（与下面给行做 scale 补偿同一思路）：
    // rect.height 是屏幕上的高度，除以 scale 得到在画布容器里渲染出同样视觉高度的布局高度
    const visualH = rect.height || (rowEl.offsetHeight || ROW_H) * scale;
    ph.style.height = Math.round(visualH / (scale || 1)) + "px";
    rowsBox.insertBefore(ph, rowEl);
    const from = [...rowsBox.children].indexOf(ph);

    rowEl.style.position = "fixed";
    rowEl.style.left = rect.left + "px";
    rowEl.style.top = rect.top + "px";
    rowEl.style.width = (rowEl.offsetWidth || rect.width) + "px";
    rowEl.style.zIndex = "100000";
    rowEl.style.pointerEvents = "none";
    rowEl.style.transformOrigin = "top left";
    if (Math.abs(scale - 1) > 0.001) rowEl.style.transform = `scale(${scale})`;
    rowEl.classList.add("ak-dragging");
    document.body.appendChild(rowEl);

    drag = {
      el: rowEl,
      ph,
      from,
      dy: y - rect.top,
      w: rect.width,
      h: rect.height,
      moved: false,
      // 缓存的拖动起点几何（屏幕坐标）：rowH 是行的视觉高度，n 是除占位条外的行数
      boxTop: boxRect.top,
      boxBot: boxRect.bottom,
      rowH: rect.height || ROW_H,
      n: rowsBox.children.length - 1,
      raf: 0,
      y: 0,
    };
    window.addEventListener("pointermove", onDragMove, true);
    window.addEventListener("pointerup", onDragEnd, true);
    window.addEventListener("pointercancel", onDragEnd, true);
    // 拖动期间别让浏览器启动"拖拽文字"的原生 drag
    document.addEventListener("dragstart", blockDragStart, true);
  }

  function onDragMove(ev) {
    if (!drag) return;
    ev.preventDefault();
    drag.moved = true;
    const top = Math.max(4, Math.min(window.innerHeight - drag.h - 4, ev.clientY - drag.dy));
    drag.el.style.top = top + "px";
    // rAF 节流：pointermove 每帧可能来几十次，占位槽每帧只算一次
    drag.y = ev.clientY;
    if (!drag.raf) drag.raf = requestAnimationFrame(applyDragSlot);
  }

  /**
   * 用 beginDrag 缓存的几何算占位条的目标槽位（O(1)，不遍历行）。
   * 语义与原来一致：鼠标在某一行上半 → 插到它前面；下半 → 插到它后面；
   * 出界 12px 不动。ph 当前槽位要参与判断（ph 下面的行整体下移了一槽）。
   */
  function applyDragSlot() {
    const d = drag;
    if (!d) return;
    d.raf = 0;
    const y = d.y;
    if (y < d.boxTop - 12 || y > d.boxBot + 12) return;
    const n = d.n;
    const u = (y - d.boxTop) / d.rowH;
    let p;
    if (u <= 0) p = 0;
    else if (u >= n) p = n;
    else {
      const s = Math.floor(u);
      const cur = [...rowsBox.children].indexOf(d.ph);
      if (s === cur) return; // 鼠标悬在占位条自己那一槽：不动
      const frac = u - s;
      // s < cur：鼠标下是第 s 行；s > cur：ph 占了一槽，鼠标下是第 s-1 行
      p = s < cur ? s + (frac < 0.5 ? 0 : 1) : s - (frac < 0.5 ? 1 : 0);
    }
    // 占位条自己是 pointer-events:none，elementFromPoint 碰不到它，直接按槽位摆
    const kids = [...rowsBox.children].filter((k) => k !== d.ph);
    const ref = kids[p] || null;
    if (ref) {
      if (d.ph.nextSibling !== ref) rowsBox.insertBefore(d.ph, ref);
    } else if (rowsBox.lastElementChild !== d.ph) {
      rowsBox.appendChild(d.ph);
    }
  }

  function onDragEnd() {
    if (!drag) return;
    const d = drag;
    // 先把最后一帧的槽位算完再取目标下标，否则快速松手会用陈旧的占位条位置
    if (d.raf) {
      cancelAnimationFrame(d.raf);
      applyDragSlot();
    }
    const alive = d.ph.parentElement === rowsBox;
    const to = alive ? [...rowsBox.children].indexOf(d.ph) : -1;

    stopDragListeners();
    d.el.classList.remove("ak-dragging");
    d.el.style.cssText = "";
    if (alive) d.ph.replaceWith(d.el);
    else d.el.remove();
    d.ph.remove();
    drag = null;
    swallowNextClick();

    if (alive && to >= 0 && to !== d.from) api.moveRow(d.from, to);
  }

  // 面板重绘 / 收尾时把拖拽状态清干净
  function abortDrag() {
    if (!drag) return;
    if (drag.raf) cancelAnimationFrame(drag.raf);
    stopDragListeners();
    drag.el.remove();
    drag.ph.remove();
    drag = null;
  }

  rowsBox.title = "长按任意一行可上下拖动，调整 LoRA 顺序";
  rowsBox.addEventListener("contextmenu", (e) => {
    if (hold || drag) e.preventDefault();
  });
  rowsBox.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    // 输入框 / 浮层 / 删除按钮不参与长按拖动：
    // 在查询框里长按要能选字，长按 ✕ 也不该被当成「拿起这一行」。
    // 其它地方（含圆点、徽章、权重按钮）都能当拖拽把手 —— 随机行几乎全是按钮，
    // 以前把 button 一起排掉，导致随机行只剩几像素的缝隙能拖，等于拖不动。
    if (e.target.closest("input, textarea, select, .ak-del, [contenteditable='true']")) return;
    if (drag) return;
    const rowEl = e.target.closest(".ak-row");
    if (!rowEl || rowEl.parentElement !== rowsBox) return;
    startHold(rowEl, e, !!e.target.closest("button"));
  });

  function refresh() {
    holdCleanup();
    abortDrag();
    const rows = api.getRows();
    const on = api.getRandomOn();
    bRnd.textContent = on ? "🎲 随机 ON" : "🎲 随机 OFF";
    bRnd.classList.toggle("on", on);
    bRnd.title = on
      ? "随机总开关：开（固定行 + 随机行都加载）— 点击关闭"
      : "随机总开关：关（只加载固定行）— 点击打开";

    const anyOn = rows.some((r) => r.on !== false);
    bAll.classList.toggle("on", anyOn);
    bAll.textContent = anyOn ? "◉ 全部" : "◎ 全部";

    // 错误条：lora_data 解析失败时显示（原始字符串保持不动，编辑不写回）
    const err = typeof api.getParseError === "function" ? api.getParseError() : null;
    errBar.style.display = err ? "flex" : "none";
    if (err) {
      const acked = typeof api.parseErrAcked === "function" && api.parseErrAcked();
      errText.textContent = acked
        ? "lora_data 无法解析 · 面板只读中（编辑暂不写回）"
        : "lora_data 无法解析 — 面板暂为只读";
      bErrAck.disabled = acked;
    }

    rowsBox.innerHTML = "";
    rows.forEach((r, i) => {
      const rowEl = buildRow(api, r, i, on);
      // 随机 OFF 时把随机行压暗：它们这轮根本不参与，别让人以为还会抽
      if (r.mode === "random" && !on) rowEl.classList.add("muted");
      rowsBox.appendChild(rowEl);
    });
    rowEls = [...rowsBox.children];

    root.style.height = panelHeight(rows.length, err ? ERR_H : 0) + "px";
    api.onResize?.();

    // 触发词是静态信息，查一次就进缓存。只有真的拿到了新内容才重画一次 ——
    // 否则每次改权重都重画，会把正在输入的框打断。
    const names = rows.filter((r) => r.lora).map((r) => r.lora);
    if (names.length && typeof api.prefetchTriggers === "function") {
      const sig = names.map((n) => api.triggerOf(n)).join("\u0000");
      api.prefetchTriggers(names, () => {
        if (!root.isConnected) return;
        if (names.map((n) => api.triggerOf(n)).join("\u0000") !== sig) refresh();
      });
    }
  }

  refresh();
  return {
    refresh,
    root,
    /**
     * 局部刷新：只重画第 i 行的 →N 徽标 / ⚡ 触发词标记（onExecuted 用，
     * 避免全量重建打断正在输入的查询框）。找不到行 DOM 返回 false，
     * 由调用方回落到全量 refresh。
     */
    paintPick: (i) => {
      const rowEl = rowEls[i];
      if (!rowEl || !rowEl.isConnected || typeof rowEl._akPaint !== "function") return false;
      try {
        rowEl._akPaint();
        return true;
      } catch {
        return false;
      }
    },
  };
}

/* ------------------------------------------------------------ LoRA 多选器 */

export function openLoraPicker(opt) {
  injectCSS();
  closeMenu();

  const { loras = [], multi = true, initial = [], onOk, title = "选择 LoRA" } = opt || {};
  // 单选也要把当前值勾上，不然打开时看不出现在用的是哪个。
  // 旧工作流里的路径可能是反斜杠或大小写不一致，归一化后按小写对齐，
  // 否则会出现「明明有值，打开却是空的」。
  const byLow = new Map();
  for (const f of loras) byLow.set(String(f).toLowerCase(), f);
  const sel = new Set();
  for (const x of initial || []) {
    const hit = byLow.get(String(x || "").replace(/\\/g, "/").toLowerCase());
    if (hit) sel.add(hit);
  }
  let lastIdx = -1;

  const win = makeFloat("loraPicker", 720);
  win.setTitle(multi ? "📄 " + title + "（可多选）" : "📄 " + title);

  const tb = el("div", "ak-box-tb");
  const search = el("input");
  search.type = "text";
  search.placeholder = "搜索名称或合集目录…（Esc 关闭 / 回车确定）";
  tb.append(search);

  const bClear = el("button", "ak-btn", "清空已选");
  bClear.onclick = () => {
    sel.clear();
    paint();
  };
  const bAllSel = el("button", "ak-btn", "全选结果");
  bAllSel.onclick = () => {
    const its = filtered();
    // 「全选结果」绕过 CAP：空搜索词下能一次加数千行，先确认数量再选
    if (its.length > CAP && !confirm(`结果共 ${its.length} 个，超过显示上限 ${CAP}，确认全部加入？`)) return;
    for (const n of its) sel.add(n);
    paint();
  };
  if (multi) tb.append(bClear, bAllSel);

  const list = el("div", "ak-list");

  const ft = el("div", "ak-box-ft");
  const selInfo = el("div", "sel", "");
  const g1 = el("div", "grow");
  const bCancel = el("button", "ak-btn", "取消");
  bCancel.onclick = close;
  const bOk = el("button", "ak-btn pri", multi ? "添加" : "确定");
  bOk.onclick = confirm;
  ft.append(selInfo, g1, bCancel, bOk);

  win.body.append(tb, list, ft);
  win.onClose(close);
  win.onDispose(() => document.removeEventListener("keydown", onKey, true));
  function close() {
    win.destroy();
  }

  function confirm() {
    const picked = multi ? [...sel] : [...sel].slice(0, 1);
    if (!picked.length) {
      search.focus();
      search.style.borderColor = "#b05a5a";
      return;
    }
    close();
    onOk?.(picked);
  }

  function filtered() {
    const q = search.value.toLowerCase().trim();
    const src = q ? loras.filter((x) => x.toLowerCase().includes(q)) : loras;
    return src;
  }

  const CAP = 500;
  let lastQ = "";
  /** 本次 paint() 画出的行元素，与 filtered() 结果下标对齐（就地切换勾选状态用） */
  const rowEls = [];

  const updateSelInfo = () => {
    if (!multi) return;
    selInfo.textContent = `已选 ${sel.size} 个`;
    bOk.textContent = sel.size ? `添加 ${sel.size} 个` : "添加";
  };

  function paint() {
    // 换了搜索词，列表下标全变了 → 之前 Shift 区间的锚点作废
    const qChanged = search.value !== lastQ;
    if (qChanged) {
      lastQ = search.value;
      lastIdx = -1;
    }
    const items = filtered();
    // 重画会清空 list，scrollTop 跟着归零。几百个 LoRA 时点一下第 200 项就跳回顶部，
    // 没法连着选 —— 只有「换了搜索词」才该回到顶部。
    const keepTop = qChanged ? 0 : list.scrollTop;
    list.innerHTML = "";
    rowEls.length = 0;
    win.setNote(`共 ${loras.length} 个`);
    if (multi) updateSelInfo();
    else selInfo.textContent = "";

    for (let k = 0; k < Math.min(items.length, CAP); k++) {
      const name = items[k];
      const it = el("div", "ak-it");
      if (sel.has(name)) it.classList.add("sel");
      // 单选也画勾选框，这样一眼能看出当前用的是哪个
      it.appendChild(el("div", "cb", sel.has(name) ? "✓" : ""));
      const dir = dirOf(name);
      if (dir) it.appendChild(el("span", "dir", dir + "/"));
      it.appendChild(el("span", "base", shortName(name)));

      it.onclick = (e) => {
        if (multi) {
          const touched = [];
          if (e.shiftKey && lastIdx >= 0) {
            const [a, b] = lastIdx < k ? [lastIdx, k] : [k, lastIdx];
            const want = !sel.has(name);
            for (let j = a; j <= b; j++) {
              const nm = items[j];
              if (!nm) continue;
              if (want) sel.add(nm);
              else sel.delete(nm);
              touched.push(j);
            }
          } else {
            // Ctrl / 普通点击都是切换这一项的选中态
            if (sel.has(name)) sel.delete(name);
            else sel.add(name);
            touched.push(k);
          }
          lastIdx = k;
          // 只更新受影响行的 class / 勾选标记和底栏计数，不重建整表
          for (const j of touched) {
            const rowEl = rowEls[j];
            if (!rowEl) continue;
            const on = sel.has(items[j]);
            rowEl.classList.toggle("sel", on);
            const cb = rowEl.firstChild;
            if (cb) cb.textContent = on ? "✓" : "";
          }
          updateSelInfo();
        } else {
          sel.clear();
          sel.add(name);
          confirm();
        }
      };
      it.ondblclick = () => {
        if (!multi) return;
        sel.add(name);
        confirm();
      };
      list.appendChild(it);
      rowEls.push(it);
    }

    if (!items.length) {
      list.appendChild(el("div", "ak-empty", "（没有匹配项）"));
    } else if (items.length > CAP) {
      list.appendChild(
        el("div", "ak-empty", `…还有 ${items.length - CAP} 项，请继续输入关键词缩小范围`)
      );
    }
    // 内容填完再恢复滚动位置（先设没用：那时 scrollHeight 还是 0）
    if (keepTop) list.scrollTop = keepTop;
  }

  function onKey(e) {
    if (!win.isTop()) {
      // 不是顶层：不关窗，但 Esc 也不能漏给 ComfyUI ——
      // 画布拿到 Esc 会取消当前执行 / 清空选择，浮窗还开着就出事了
      if (e.key === "Escape") e.stopPropagation();
      return;
    }
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    } else if (e.key === "Enter") {
      e.stopPropagation();
      confirm();
    }
  }
  document.addEventListener("keydown", onKey, true);
  // 搜索词去抖：每敲一个字就全量重建几百项太重
  let searchTimer = 0;
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(paint, 120);
  });
  search.addEventListener("keydown", (e) => e.stopPropagation());

  paint();
  win.place();
  setTimeout(() => search.focus(), 30);
}

/* ------------------------------------------------------------ 抽卡范围选择器（目录 + 具体 LoRA） */

/** 从 LoRA 文件列表推导所有目录，以及每个目录（含子目录）下的文件数 */
export function collectDirs(files) {
  const counts = new Map();
  for (const f of files || []) {
    const parts = String(f).split(/[\\/]/);
    parts.pop();
    for (let k = 1; k <= parts.length; k++) {
      const d = parts.slice(0, k).join("/");
      counts.set(d, (counts.get(d) || 0) + 1);
    }
  }
  return counts;
}

/** 这个文件是否落在某个已选目录（含子目录）里 */
function underAny(path, dirs) {
  const low = String(path).toLowerCase();
  for (const d of dirs) {
    if (low.startsWith(String(d).toLowerCase() + "/")) return true;
  }
  return false;
}

/**
 * 抽卡范围选择器：既能勾文件夹（含子目录），也能精确勾单个 LoRA 文件。
 * 返回 { dirs: [...], files: [...] }，两者可叠加，后端取并集。
 */
export function openScopePicker(opt) {
  injectCSS();
  closeMenu();

  const {
    loras = [],
    initialDirs = [],
    initialFiles = [],
    onOk,
    title = "抽卡范围",
    parent = null,
  } = opt || {};

  const counts = collectDirs(loras);

  /**
   * 旧工作流 / 手改 JSON 里的路径可能是反斜杠、带首尾斜杠、大小写不一致。
   * 直接塞进 Set 会因为对不上 counts 的 key 而被静默丢掉 —— 表现就是
   * 「明明选过目录，打开范围窗口却是空的」。这里统一归一化后按小写对齐。
   */
  const normPath = (p) => String(p || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const dirByLow = new Map();
  for (const d of counts.keys()) dirByLow.set(d.toLowerCase(), d);
  const fileByLow = new Map();
  for (const f of loras) fileByLow.set(String(f).toLowerCase(), f);

  const selD = new Set();
  for (const d of initialDirs || []) {
    const hit = dirByLow.get(normPath(d).toLowerCase());
    if (hit) selD.add(hit);
  }
  const selF = new Set();
  for (const f of initialFiles || []) {
    const hit = fileByLow.get(normPath(f).toLowerCase());
    if (hit) selF.add(hit);
  }

  // 目录和文件排成一条按路径排序的扁平列表：目录排在它的子项之前
  const items = [];
  for (const d of counts.keys()) items.push({ kind: "dir", path: d });
  for (const f of loras) items.push({ kind: "file", path: f });
  items.sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : a.kind === "dir" ? -1 : 1
  );

  let lastIdx = -1;
  let lastKind = "";

  const win = makeFloat("dirPicker", 580, parent);
  win.setTitle("📁 " + title + "（目录 / 文件都能选）");

  const tb = el("div", "ak-box-tb");
  const search = el("input");
  search.type = "text";
  search.placeholder = "搜索目录或 LoRA 名…（Esc 关闭 / 回车确定）";
  tb.append(search);

  const bClear = el("button", "ak-btn", "清空");
  bClear.onclick = () => {
    selD.clear();
    selF.clear();
    paint();
  };
  const bAllSel = el("button", "ak-btn", "全选结果");
  bAllSel.onclick = () => {
    const its = filtered();
    // 「全选结果」绕过 CAP：空搜索词下能一次加数千行，先确认数量再选
    if (its.length > CAP && !confirm(`结果共 ${its.length} 个，超过显示上限 ${CAP}，确认全部加入？`)) return;
    for (const it of its) {
      if (it.kind === "dir") selD.add(it.path);
      else selF.add(it.path);
    }
    paint();
  };
  tb.append(bClear, bAllSel);

  const list = el("div", "ak-list");
  const ft = el("div", "ak-box-ft");
  const selInfo = el("div", "sel", "");
  const g1 = el("div", "grow");
  const bCancel = el("button", "ak-btn", "取消");
  bCancel.onclick = close;
  const bOk = el("button", "ak-btn pri", "确定");
  bOk.onclick = confirm;
  ft.append(selInfo, g1, bCancel, bOk);

  win.body.append(tb, list, ft);
  win.onClose(close);
  win.onDispose(() => document.removeEventListener("keydown", onKey, true));

  function close() {
    win.destroy();
  }

  function confirm() {
    // 被选中目录覆盖的文件没必要再单独记一遍：后端本来就取并集，
    // 留着只会让「📁N」把同一个文件数两次。
    const files = [...selF].filter((f) => !underAny(f, selD));
    close();
    onOk?.({ dirs: [...selD], files });
  }

  function filtered() {
    const q = search.value.toLowerCase().trim();
    return q ? items.filter((it) => it.path.toLowerCase().includes(q)) : items;
  }

  function countIncluded() {
    let n = 0;
    for (const f of loras) {
      if (selF.has(f) || underAny(f, selD)) n++;
    }
    return n;
  }

  const CAP = 600;
  let lastQ = "";
  /** 本次 paint() 画出的行元素，与 filtered() 结果下标对齐（就地切换勾选状态用） */
  const rowEls = [];

  const updateSelInfo = () => {
    const any = selD.size || selF.size;
    if (any) {
      const parts = [];
      if (selD.size) parts.push(`${selD.size} 个目录`);
      if (selF.size) parts.push(`${selF.size} 个文件`);
      selInfo.textContent = `已选 ${parts.join(" + ")} · 共 ${countIncluded()} 个 LoRA`;
      bOk.textContent = "确定";
    } else {
      selInfo.textContent = "不选 = 不限范围（整个 LoRA 库）";
      bOk.textContent = "不限范围";
    }
  };

  function paint() {
    // 换了搜索词，列表下标全变了 → 之前 Shift 区间的锚点作废
    const qChanged = search.value !== lastQ;
    if (qChanged) {
      lastQ = search.value;
      lastIdx = -1;
      lastKind = "";
    }
    const vis = filtered();
    // 同 LoRA 选择器：重画不该把滚动条弹回顶部，否则勾一个跳一次
    const keepTop = qChanged ? 0 : list.scrollTop;
    list.innerHTML = "";
    rowEls.length = 0;
    win.setNote(`共 ${counts.size} 个目录 / ${loras.length} 个 LoRA`);

    updateSelInfo();

    /** 就地更新一个可见行的选中 / ⊂ 状态（不重建 DOM）。切目录会影响其下文件的 ⊂ 标记 */
    const applyRowState = (k) => {
      const itm = vis[k];
      const rowEl = rowEls[k];
      if (!itm || !rowEl) return;
      const isDir = itm.kind === "dir";
      const s = isDir ? selD : selF;
      const on = s.has(itm.path);
      const covered = !on && !isDir && underAny(itm.path, selD);
      rowEl.classList.toggle("sel", on);
      rowEl.classList.toggle("inc", covered);
      const cb = rowEl.firstChild;
      if (cb) cb.textContent = on ? "✓" : covered ? "⊂" : "";
    };

    for (let k = 0; k < Math.min(vis.length, CAP); k++) {
      const it = vis[k];
      const isDir = it.kind === "dir";
      const set = isDir ? selD : selF;
      const on = set.has(it.path);
      const covered = !on && !isDir && underAny(it.path, selD);

      const row = el("div", "ak-it" + (on ? " sel" : "") + (covered ? " inc" : ""));
      if (isDir) {
        row.appendChild(el("div", "cb", on ? "✓" : ""));
        row.appendChild(el("span", "base", "📁 " + it.path));
        row.appendChild(el("span", "cntx", counts.get(it.path) + " 个"));
      } else {
        row.appendChild(el("div", "cb", on ? "✓" : covered ? "⊂" : ""));
        const d = dirOf(it.path);
        if (d) row.appendChild(el("span", "dir", d + "/"));
        row.appendChild(el("span", "base", shortName(it.path)));
      }

      row.onclick = (e) => {
        if (e.shiftKey && lastIdx >= 0 && lastKind === it.kind) {
          const [a, b] = lastIdx < k ? [lastIdx, k] : [k, lastIdx];
          const want = !set.has(it.path);
          for (let j = a; j <= b; j++) {
            const nm = vis[j];
            if (!nm || nm.kind !== it.kind) continue;
            if (want) set.add(nm.path);
            else set.delete(nm.path);
          }
        } else if (set.has(it.path)) {
          set.delete(it.path);
        } else {
          set.add(it.path);
        }
        lastIdx = k;
        lastKind = it.kind;
        // 只就地更新可见行的状态与底栏计数，不重建整表
        for (let j = 0; j < vis.length; j++) applyRowState(j);
        updateSelInfo();
      };
      list.appendChild(row);
      rowEls.push(row);
    }

    if (!vis.length) list.appendChild(el("div", "ak-empty", "（没有匹配的目录或 LoRA）"));
    else if (vis.length > CAP) {
      list.appendChild(
        el("div", "ak-empty", `…还有 ${vis.length - CAP} 项，请继续输入关键词缩小范围`)
      );
    }
    if (keepTop) list.scrollTop = keepTop;
  }

  function onKey(e) {
    if (!win.isTop()) {
      if (e.key === "Escape") e.stopPropagation();
      return;
    }
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    } else if (e.key === "Enter") {
      e.stopPropagation();
      confirm();
    }
  }
  document.addEventListener("keydown", onKey, true);
  // 搜索词去抖：每敲一个字就全量重建几百项太重
  let searchTimer = 0;
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(paint, 120);
  });
  search.addEventListener("keydown", (e) => e.stopPropagation());

  paint();
  win.place();
  setTimeout(() => search.focus(), 30);
}

/** 老名字留着，别的地方还在用 */
export const openDirPicker = openScopePicker;

/* ------------------------------------------------------------ 查询行编辑 */

export function openQueryDialog(opt) {
  injectCSS();
  const { row = {}, title = "随机查询行", onOk, loras = [] } = opt || {};
  let dirs = Array.isArray(row.dirs) ? row.dirs.filter(Boolean) : [];
  let picks = Array.isArray(row.files) ? row.files.filter(Boolean) : [];

  const win = makeFloat("queryRow", 560);
  win.setTitle("🎲 " + title);

  const r1 = el("div", "ak-qrow");
  const q = el("input");
  q.type = "text";
  q.value = row.query || "";
  q.placeholder = "流萤|卡提希娅   多个关键词用 | 隔开（填片段即可）";
  r1.append(el("div", "lb", "查询词"), q);

  const r2 = el("div", "ak-qrow");
  const c = el("input");
  c.type = "text";
  c.value = row.count != null && row.count !== "" ? String(row.count) : "2";
  c.placeholder = "2";
  c.style.flex = "0 0 90px";
  r2.append(el("div", "lb", "抽几个"), c);

  // 抽卡范围：目录（含子目录）和具体 LoRA 都能选，查询词留空就抽范围内全部
  const r4 = el("div", "ak-qrow");
  const sum = el("div", "ak-dirsum" + (dirs.length + picks.length ? "" : " none"));
  const paintScope = () => {
    const seg = [];
    if (dirs.length) seg.push("📁 " + dirs.join("、"));
    if (picks.length) seg.push("📄 " + picks.map(shortName).join("、"));
    sum.textContent = seg.length ? seg.join("   ") : "不限（整个 LoRA 库）";
    sum.title = [...dirs, ...picks].join("\n");
    sum.classList.toggle("none", !seg.length);
  };
  paintScope();
  const bDir = el("button", "ak-btn", "选择范围…");
  bDir.onclick = () => {
    openScopePicker({
      loras,
      initialDirs: dirs,
      initialFiles: picks,
      title: "抽卡范围",
      // 让范围窗认领这个查询窗：关掉查询窗时范围窗一起收，不会留下孤儿浮窗
      parent: win,
      onOk: (v) => {
        dirs = v.dirs || [];
        picks = v.files || [];
        paintScope();
      },
    });
  };
  r4.append(el("div", "lb", "抽卡范围"), sum, bDir);

  const r3 = el("div", "ak-qrow");
  const ex = el("input");
  ex.type = "text";
  ex.value = row.exclude || "";
  ex.placeholder = "可选，如 cos服 / 男";
  r3.append(el("div", "lb", "排除词"), ex);

  const tip = el("div", "ak-qtip ak-qrow");
  tip.style.display = "block";
  tip.textContent =
    "抽几个：填 2 = 固定抽 2 个；填 1-3 = 每次在 1~3 个之间随机。查询词会匹配文件名与合集目录名，中文 / 拼音 / 模糊子序列都能命中。选了抽卡范围就只在这个范围里抽（勾文件夹＝整个文件夹含子目录，勾文件＝只抽这几个），此时查询词可以留空。";

  const ft = el("div", "ak-box-ft");
  const g = el("div", "grow");
  const bCancel = el("button", "ak-btn", "取消");
  bCancel.onclick = close;
  const bOk = el("button", "ak-btn pri", "确定");
  bOk.onclick = ok;
  ft.append(g, bCancel, bOk);

  win.body.append(r1, r2, r4, r3, tip, ft);
  win.onClose(close);
  win.onDispose(() => document.removeEventListener("keydown", onKey, true));

  function close() {
    win.destroy();
  }

  function ok() {
    const v = q.value.trim();
    if (!v && !dirs.length && !picks.length) {
      q.style.borderColor = "#b05a5a";
      q.focus();
      return;
    }
    close();
    onOk?.({
      query: v,
      count: normCount(c.value),
      exclude: ex.value.trim(),
      dirs,
      files: picks,
    });
  }

  function onKey(e) {
    if (!win.isTop()) {
      if (e.key === "Escape") e.stopPropagation();
      return;
    }
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.stopPropagation();
      ok();
    }
  }
  document.addEventListener("keydown", onKey, true);
  for (const i of [q, c, ex]) i.addEventListener("keydown", (e) => e.stopPropagation());

  win.place();
  setTimeout(() => q.focus(), 30);
}
