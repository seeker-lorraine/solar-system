/* solar-syst · 视角拖拽（渐进增强）
   鼠标拖拽 / 触屏拖拽 / 滚轮与双指缩放 —— 统一走 Pointer Events。
   删除本文件后页面自动退回 CSS 里的静态视角，公转动画与数据卡均不受影响。 */
(function () {
  'use strict';

  var root = document.documentElement;
  var body = document.body;

  var DEG = 0.3;        // 灵敏度：像素 → 度
  var MAX_PITCH = 88;   // 俯仰上限，避免翻到背面
  var TAP_SLOP = 8;     // 位移小于它就判定为「点按」，不转视角
  var MIN_ZOOM = 0.4;
  var MAX_ZOOM = 3;

  var yaw = 0, pitch = 0, zoom = 1;
  var drag = null;
  var pinch = null;
  var pts = {};
  var focusDuringDrag = false;   // 本次拖拽是否顺带把焦点（选中）带到了某个天体上
  var lastTapTime = 0, lastTapX = 0, lastTapY = 0;   // 触屏双击检测（移动端 dblclick 不触发）

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* 所有视角 / 缩放变量都写在 stage(.universe) 上：自定义属性定义在 :root 时，
     每次修改都会让整棵 DOM 的 computed style 失效；缩放时 --zoom 每帧变化，
     会把 body 背景、说明面板、信息卡一起拖进重算。.solar-syst 与两层星空
     伪元素都不依赖 --zoom，收窄到舞台子树没有副作用。
     · --yaw / --pitch            实时视角，给 3D 舞台与 billboard 补偿；
     · --view-yaw / --view-pitch  只驱动球面渐变，见 syncView 说明；
     · --zoom                     由 .universe 的 scale() 消费。 */
  var stage = document.querySelector('.universe') || root;
  var FREEZE_ZOOM = 1.2;   // 超过这个倍率，拖拽期间冻结球面光照
  var HEAVY_ZOOM = 1.8;    // 超过这个倍率，卸载装饰性大合成层（见 is-zoomed）

  var rafId = 0;
  var lastYaw = NaN, lastPitch = NaN, lastZoom = NaN, lastView = '';
  var rotating = false;
  var heavyZoom = false;

  /* 只有真正滑动（超过点按阈值）才标记旋转中：触屏 :hover 有粘滞性，
     单纯点按天体不应被这个状态影响，否则点按选中 / 数据卡会失效。 */
  function setRotating(on) {
    if (on === rotating) { return; }
    rotating = on;
    body.classList.toggle('is-rotating', on);
  }

  /* 放大到接近上限时，12 个被 orb 动画提升的轨道盘 + 两层 1800×1800 星空
     点阵 + 320px 超采样日冕会一起争抢移动 GPU 显存；显存不足时合成层被
     临时驱逐，露出的就是深空底色（用户看到的「太阳位置黑色闪烁」）。
     用类名让 CSS 提前卸载装饰层，缩回阈值以下自动恢复。 */
  function setHeavyZoom(on) {
    if (on === heavyZoom) { return; }
    heavyZoom = on;
    body.classList.toggle('is-zoomed', on);
  }

  function syncView() {
    var v = yaw.toFixed(2) + '|' + pitch.toFixed(2);
    if (v === lastView) { return; }
    lastView = v;
    stage.style.setProperty('--view-yaw', yaw.toFixed(2) + 'deg');
    stage.style.setProperty('--view-pitch', pitch.toFixed(2) + 'deg');
  }

  function flush() {
    rafId = 0;
    if (yaw !== lastYaw || pitch !== lastPitch) {
      lastYaw = yaw; lastPitch = pitch;
      stage.style.setProperty('--yaw', yaw.toFixed(2) + 'deg');
      stage.style.setProperty('--pitch', pitch.toFixed(2) + 'deg');
      /* 放大后各天体的多层渐变重绘面积按 zoom² 增长，逐帧重算会让移动端合成层
         来不及上传而闪烁。放大拖拽时冻结球面光照，松手再一次性同步；未放大时
         保持实时跟随，交互观感不变。 */
      if (!body.classList.contains('is-dragging') || zoom <= FREEZE_ZOOM) {
        syncView();
      }
    }
    if (zoom !== lastZoom) {
      lastZoom = zoom;
      stage.style.setProperty('--zoom', zoom.toFixed(3));
      setHeavyZoom(zoom > HEAVY_ZOOM);
    }
  }

  /* 移动端 pointermove 可达 120Hz，合并成「一帧一次」并只写变化的变量，
     避免两帧之间反复失效 3D 合成层。 */
  function apply() {
    if (!rafId) { rafId = window.requestAnimationFrame(flush); }
  }

  /* 监听 document：这样在说明面板、信息卡上方按下也能拖动 */
  document.addEventListener('pointerdown', function (e) {
    if (e.button != null && e.button !== 0) return;   // 只响应主键
    pts[e.pointerId] = e;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: yaw, pitch: pitch, moved: 0 };
    focusDuringDrag = false;
    body.classList.add('is-dragging');
  });

  document.addEventListener('pointermove', function (e) {
    if (pts[e.pointerId]) { pts[e.pointerId] = e; }

    /* 双指缩放 */
    var ids = Object.keys(pts);
    if (ids.length === 2) {
      var a = pts[ids[0]], b = pts[ids[1]];
      var d = Math.sqrt(Math.pow(a.clientX - b.clientX, 2) + Math.pow(a.clientY - b.clientY, 2));
      if (!pinch) {
        pinch = { d: d, zoom: zoom };
        drag = null;                    // 双指时取消旋转，避免打架
        setRotating(true);              // 缩放同样要冻结触屏粘滞的 hover 链路
      } else {
        zoom = clamp(pinch.zoom * (d / pinch.d), MIN_ZOOM, MAX_ZOOM);
        apply();
      }
      return;
    }

    /* 单指 / 鼠标拖拽 */
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.x;
    var dy = e.clientY - drag.y;
    drag.moved = Math.max(drag.moved, Math.abs(dx) + Math.abs(dy));
    if (drag.moved <= TAP_SLOP) return;   // 还没超过阈值 → 当成点按
    setRotating(true);                    // 确认为滑动：冻结 hover / 数据卡反馈
    yaw = drag.yaw + dx * DEG;
    pitch = clamp(drag.pitch - dy * DEG, -MAX_PITCH, MAX_PITCH);
    apply();
  });

  function endDrag(e) {
    delete pts[e.pointerId];
    if (Object.keys(pts).length < 2) { pinch = null; }

    if (drag && e.pointerId === drag.id) {
      /* 只有「拖拽过程中顺手聚焦到某颗星球」才清掉焦点；
         否则会把用户从列表里选中的天体一起清掉（选中 = 聚焦） */
      if (drag.moved > TAP_SLOP && focusDuringDrag &&
          document.activeElement && document.activeElement.blur) {
        document.activeElement.blur();
      }
      /* 触屏点一下（没拖动）时检测双击，移动端 dblclick 不会触发 */
      if (drag.moved <= TAP_SLOP && e.pointerType === 'touch') {
        detectDoubleTap(e);
      }
      drag = null;
    }

    /* 只要没有指针还按着就一定要收尾。
       双指缩放时 drag 已被置空，走不到上面的分支 —— 若不在这里兜底，
       body.is-dragging 会永远留着，导致数据卡再也弹不出来。 */
    if (Object.keys(pts).length === 0) {
      pinch = null;
      body.classList.remove('is-dragging');
      setRotating(false);   // 解冻命中与反馈，松手后数据卡可正常弹出
      syncView();   // 解冻：把放大拖拽期间冻结的球面光照同步到最终视角
    }
  }
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);
  /* 指针移出窗口：直接收尾，避免在窗口外松手后状态卡住
     （没用 setPointerCapture —— 它会把 click 重定向到 body，导致点按天体无法聚焦、数据卡失效） */
  document.addEventListener('pointerleave', endDrag);

  /* 移动端双击空白处复位（桌面端用下面的 dblclick） */
  function detectDoubleTap(e) {
    var now = Date.now();
    if (now - lastTapTime < 300 &&
        Math.abs(e.clientX - lastTapX) < 40 && Math.abs(e.clientY - lastTapY) < 40) {
      yaw = 0; pitch = 0; zoom = 1; apply();
      lastTapTime = 0;
    } else {
      lastTapTime = now; lastTapX = e.clientX; lastTapY = e.clientY;
    }
  }

  /* 双击 / 双击触摸复位 */
  document.addEventListener('dblclick', function () {
    yaw = 0; pitch = 0; zoom = 1;
    apply();
  });

  /* 兜底：切走标签页 / 窗口失焦时强制复位，防止 is-dragging 卡死 */
  window.addEventListener('blur', function () {
    pts = {};
    drag = null;
    pinch = null;
    body.classList.remove('is-dragging');
    setRotating(false);
    syncView();   // 切走标签页时也要解冻，避免回来后球面停在旧角度
  });

  /* ── 左侧天体列表 ⇄ 右侧天体 联动 ──────────────────────────
     选中状态复用已有的 :focus 通道（轨道 div 带 tabindex），
     所以数据卡、高亮全部沿用现成 CSS，这里只负责「点列表 → 聚焦 + 同步列表高亮」。 */
  var legend = document.querySelector('.legend');
  var items = legend ? Array.prototype.slice.call(legend.querySelectorAll('[data-target]')) : [];

  function setActive(name) {
    items.forEach(function (btn) {
      btn.classList.toggle('is-active', !!name && btn.getAttribute('data-target') === name);
    });
  }

  items.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var name = btn.getAttribute('data-target');
      var el = document.getElementById(name);
      if (el) { el.focus({ preventScroll: true }); }
      setActive(name);
    });
  });

  /* 焦点变化 → 同步列表高亮（直接点按 / Tab 到某颗天体时同样生效） */
  document.addEventListener('focusin', function (e) {
    var t = e.target;
    if (t && t.dataset && t.dataset.name) { setActive(t.dataset.name); }
    if (drag) { focusDuringDrag = true; }
  });
  document.addEventListener('focusout', function () {
    window.setTimeout(function () {
      var a = document.activeElement;
      var inLegend = a && a.closest && a.closest('.legend');
      if (!a || (!a.dataset.name && !inLegend)) { setActive(null); }
    }, 0);
  });

  /* 滚轮缩放 */
  document.addEventListener('wheel', function (e) {
    e.preventDefault();
    zoom = clamp(zoom * (e.deltaY > 0 ? 0.92 : 1.08), MIN_ZOOM, MAX_ZOOM);
    apply();
  }, { passive: false });

  apply();
})();
