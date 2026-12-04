# solar-system v1.2.3

手机端画面闪烁专项修复 📱

v1.2.2 引入 360° 视角拖拽与写实渐变后，手机上暴露出一类只在旋转 / 缩放时出现的闪烁：轻则太阳位置抖动，重则整屏露出深空底色。本版本重写交互层与合成层策略，把「高频写入合并 → 变量分层 → 高倍率图层降级」串成一套完整方案。公转、数据卡、行星环等主体仍由 CSS 驱动；删除 `js/view.js` 后页面退回静态视角且不报错。

## 🐛 修复

### 旋转闪烁：写入合并与变量分层

- `js/view.js` 原先在每个 `pointermove` 同步把 `--yaw` / `--pitch` 写入 `<html>`，使全页依赖视角的渐变逐帧重新求值。现在统一走 `requestAnimationFrame`，合并成「一帧一次」且只写实际变化的变量；写入位置从 `<html>` 收窄到 `.universe`，不再让 body 背景、说明面板、信息卡参与重算。
- 视角变量拆成两组：`--yaw` / `--pitch` 是实时值，仅驱动 3D 舞台、billboard 反向补偿与太阳补偿；`--view-yaw` / `--view-pitch` 驱动全部 48 处球面渐变。放大拖拽（`zoom > FREEZE_ZOOM`，默认 `1.2`）期间冻结后者，松手或窗口失焦时一次性同步到最终视角，未放大时仍实时跟随。
- 太阳改为静态光球渐变（自发光球体各向同性，不做 `sin()` 视角联动），并用 `translateZ(1px)` 抬离与轨道圆盘共面的平面，消除 `preserve-3d` 下的深度排序抖动。
- `sunGlow` 逐帧修改 `.sun` 的 `box-shadow` 的写法删除：静态日冕留在 `.sun`，呼吸效果移到 `.sun:after` 的静态渐变贴图，`sunGlowPulse` 只改 `opacity`；旋转期间与两层 `starShimmer` 一并暂停。

### 缩放路径：贴图尺寸与显存预算

- 缩放拆成两层：`.solar-syst` 只保留静态 `--scale` 响应式缩放，`.universe` 承担动态 `--zoom`。父子相乘与原实现等价，但两层 1800×1800 的星空点阵不再随 `--zoom` 被拉到 5400×5400 而分块光栅化。
- 放大到接近上限（`zoom > HEAVY_ZOOM`，默认 `1.8`）时给 `<body>` 加 `is-zoomed`：停掉 `starShimmer` 与 `sunGlowPulse`、撤销星空的 `will-change` 常驻提升、移除太阳两层大 blur 的 `box-shadow`，日冕改由 `.sun:after` 静态渐变独自承担（选中时加浓）。缩回阈值以下全部自动恢复。这解决的是手机上「放大到最大后太阳位置出现黑色闪烁」——12 个被 `orb` 提升的轨道盘之外，不再同时驻留两层巨型点阵与超采样大阴影。
- 移除 `body` 上多余的 `background-attachment: fixed`（页面 `overflow:hidden` 永不滚动，移动 WebKit 会为它单独重合成，是黑块常见来源），并加与渐变末端同色的兜底。

### 交互链路：避免 hover 与数据卡反复切换

- 新增 `is-rotating`：只在位移超过 `TAP_SLOP` 后才置位，触屏粘滞的 `:hover` 不再在滑动中反复触发重绘；期间切断 3D 舞台命中、禁用过渡，并让全部 13 条 `body:has()` 数据卡规则失配。单纯点按、列表选中与键盘 Tab 不受影响。
- 删掉 `border-color` / `box-shadow` 的过渡（外圈轨道盘直径 780px、光晕按 `--tex` 放大 8 倍，插值会让超大图层逐帧重绘）；`transition: scale` 是无效残留，一并删除。
- 太阳与小行星带的选中反馈不再用 `filter: brightness()` —— `filter` 非 none 会把 `preserve-3d` 压平为 flat，改为一次性切换更亮的静态日冕 / 高亮渐变。
- `.card` 移除 `backdrop-filter`（3D 舞台每帧变化时它会重新采样整页背景）；小行星带只保留一层 `clip-path` 裁剪并显式声明 `transform-style: flat`；舞台内所有 `div` 统一 `backface-visibility: visible`。

### 收尾

- `index.html` 的 `meta description`、正文与操作提示不再宣称「零 JavaScript」，触屏复位改为准确的「轻点两下」。
- 补全 `prefers-reduced-motion: reduce` 对数据卡、图例按钮与 404 页按钮过渡的覆盖；修正 404 页按钮 `outline: 0` 无替代焦点反馈的问题，改用 `:focus-visible`。
- README 同步变量分层、`FREEZE_ZOOM` / `HEAVY_ZOOM`、图层降级与小行星带裁剪的实现说明。

## ⚙️ 调参

`js/view.js` 顶部集中了交互参数：

- `DEG` / `MAX_PITCH` / `TAP_SLOP`：灵敏度、俯仰上限、点按与拖拽的判定阈值。
- `MAX_ZOOM`：最大缩放倍率，默认 `3`。
- `FREEZE_ZOOM`：超过该倍率才在高倍拖拽时冻结球面光照，默认 `1.2`；设为大于 `MAX_ZOOM` 可关闭。
- `HEAVY_ZOOM`：超过该倍率启用高倍率图层降级，默认 `1.8`；设为大于 `MAX_ZOOM` 可关闭，画面更完整但显存吃紧的手机可能重新出现黑闪。

## 📝 说明

- 视角联动渐变使用 CSS 三角函数（Chrome 111+ / Safari 15.4+），每个天体都保留静态渐变兜底；高倍率降级下 `--view-*` 仍在松手后同步，光照结果不会丢失。
- 删除 `js/view.js` 后仍可退回纯 CSS 静态视角：所有视角变量都带 `0deg` 兜底，`--zoom` 兜底 `1`。
- 悬停 / 选中的高亮改为即时切换（没有渐变过渡），反馈更干脆，代价是大尺寸图层不再逐帧重绘；选中态的视觉语义不变。
- 超过 `HEAVY_ZOOM` 后星空与日冕不再呼吸，但太阳仍有静态渐变日冕与选中加亮。
- v1.2.2 中「把 `--yaw` / `--pitch` 写入 `<html>` 并注入渐变」描述的是当时的实现；本版本起渐变改用 `--view-yaw` / `--view-pitch`，变量写入位置也收窄到 `.universe`。

**Full Changelog**: https://github.com/seeker-lorraine/solar-system/compare/v1.2.2...v1.2.3
