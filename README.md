# 水豚噜噜 · LULU'S DESK

**一只常驻桌面的 3D 水豚，也是一整套日程与自律工作台。**

[![License: MIT](https://img.shields.io/badge/License-MIT-c58a45.svg)](LICENSE)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24c8db.svg)](https://tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-149eca.svg)](https://react.dev/)
[![Rust](https://img.shields.io/badge/Rust-stable-b7410e.svg)](https://www.rust-lang.org/)

> 3D 桌宠 × 日程提醒 × 四列看板 × 专注计时 × 文档导入 × 每晚自律日报

[下载安装包](https://github.com/Amber11-06/capybara-lulu/releases/latest) · [反馈问题](https://github.com/Amber11-06/capybara-lulu/issues) · [MIT 许可证](LICENSE)

![水豚噜噜桌面效果图](docs/screenshots/desktop.png)

> 上图为效果合成图：工作台与桌宠画面均来自真实运行截图。暖黄身体、大块橙色嘴筒、浅蓝眼白与蓝灰虹膜、橙色短裤和头顶带绿芽的小橘子，造型以新提供的抖音「合养精灵 / 小火人」基础造型视频为基准。

## 它能做什么

### 桌宠：会陪你，也会叫你

- 透明、无边框、置顶的 320×380 桌宠窗口。除桌宠和气泡区域外**整窗点击穿透**，不挡桌面操作。
- 造型按新参考视频调整：暖黄到橙色的光滑软胶质感，**保留无描边、无 Toon 着色的 PBR 渲染**；头部更圆更饱满，大块橙色嘴筒通过顶点遮罩与纵向渐变纹理长在脸上；眼睛改为浅蓝眼白、蓝灰虹膜、黑色瞳孔和大小两处高光，并移除上一版的上眼睑；耳朵缩小并向外侧张开，头顶橘子带一小撮绿芽；身体、手臂、短腿与橙桃色宽腿短裤重新对齐比例，手臂收细、带拇指；上一版的斜挎带和小水豚包已移除，脚下保留柔光接触阴影。
- v1.3.1 继续按反馈微调：嘴线整体上移并改为贴合鼻吻表面的薄片（张嘴/牙齿同步减小前凸）；耳朵和手臂进一步收拢贴近身体；短裤裤口改成贴合腿根的开口式结构并略微加宽腿根，使下半身到腿部的过渡更顺。
- 由本机 Rust 主进程轮询全局光标，并依据前端上报的 2D 命中矩形实时切换命中状态；不依赖 WebView 内部透明区域的 hit test。
- 单击摸摸（爱心粒子）、双击打开工作台、右键打开原生菜单、按住拖动。
- 8 种程序化动画状态，按 `remind > celebrate > dragged > petted > focus > paused > idle` 的优先级播放；夜间自动进入睡眠。呼吸、摇摆、眨眼、弹跳幅度、耳朵与橘子延迟跟随都集中在 `petTheme.anim`。
- 气泡队列最多同时显示 2 条，8 秒自动消失，悬停暂停倒计时；支持「开始专注」「查看任务」「打开日报」等动作。
- 到点未开始会弹出**独立强提醒小窗**，窗口隐藏时由主进程保留队列，恢复后补偿显示。系统通知与提示音可由设置静音。

### 看板与专注：把「想做」变成「做到」

- 四列看板：**待规划 / 待办 / 进行中 / 已完成**，支持跨列拖拽、列内排序、乐观更新与失败回滚。
- 同一时刻只允许一张卡片处于「进行中」。跨列拖动造成冲突时先确认，再由服务端原子切换。
- 状态、计时状态、来源、今日四个维度的筛选；看板折叠、分栏密度、按更新时间排序、清空已完成。
- 卡片详情可编辑标题、计划时长、优先级、负责人、备注和子任务进度，并查看日程实例、来源文档与补录入口；新建卡片时可选择提醒日期和时间。
- 计时状态机运行在 Rust 主进程：暂停、继续、完成、切换时结束旧会话、结束前提醒；30 秒心跳、系统空闲自动暂停、崩溃恢复（重启后转为暂停）。
- 有效时长只累计 `running` 的秒数；暂停与空闲不累计，空闲前的时间还会从有效时长中扣除。
- 卡片详情中可把今天线下完成的专注时长补录进来（写入 `manual=1` 的会话，不会创建实时计时状态）。

### 每晚自律日报：计划和有效，分开看

- 每天 **23:59:50** 生成当日快照；如果到点应用没运行，下次启动自动补齐漏掉的日期。
- 业务日按本地时区 **04:00** 分界。04:00 之前仍属于前一天，适合熬夜场景。
- 计划 / 有效 / 自律率三系列折线图，7 天与 30 天两种视图，点击折线或日期查看当天任务拆解。
- 日报生成后即成为快照，不随后续改动重算；未完成任务进入「未完成」，到点仍没开始的进入「错过」。

### 文档导入：先草稿，再确认

- 支持 `.xlsx` `.docx` `.md` `.txt` `.ics`。
- 本地优先：没有配置 LLM 时走内置规则解析（表头、日期、时间、重复、优先级识别）；解析失败高亮为低置信度，交给人工修正。
- 可对接任意 OpenAI 兼容的 Chat Completions 端点；模型输出会经过 Zod 校验，缺字段或格式不对时自动降级为本地结果。
- 草稿可逐项勾选、编辑、删除，确认前不写入看板。确认后按重复规则展开未来 14 天日程。
- 文档、抽取文本与确认记录会保留在本地 SQLite，最近导入可追溯。
- **PDF 与图片 OCR 不在当前范围内**（见「范围与限制」）。

## 界面

| 四列看板 | 专注 |
| --- | --- |
| ![四列看板](docs/screenshots/board.png) | ![专注](docs/screenshots/focus.png) |
| 拖拽、筛选、列折叠、卡片详情与来源标记 | 环形进度、暂停/继续、今日统计与自动暂停 |

| 自律日报 | 文档导入 |
| --- | --- |
| ![自律日报](docs/screenshots/report.png) | ![文档导入](docs/screenshots/import.png) |
| 计划/有效/自律率三系列，7 天与 30 天 | 导入预览、低置信度高亮、确认前可编辑 |

| 设置 | 强提醒 |
| --- | --- |
| ![设置](docs/screenshots/settings.png) | ![强提醒](docs/screenshots/reminder.png) |
| 提醒时机、空闲阈值、静音、LLM、卡片前缀、数据与重置 | 到点未开始后的独立置顶小窗 |

![桌宠状态](docs/screenshots/pet-moods.png)

待机、专注、暂停、打盹、被摸摸、提醒、拖拽、完成庆祝。

## 下载与运行

当前提供 **Windows 10/11 x64** 安装包，见 [Releases](https://github.com/Amber11-06/capybara-lulu/releases/latest)。

1. 下载并运行 `Capybara-Lulu_1.3.1_x64-setup.exe`。
2. 首次启动会弹出欢迎页，可以直接「载入示例数据」体验完整看板；也可以在桌宠上双击或右键「打开工作台」。
3. 需要 WebView2 Runtime（Windows 11 通常已自带，Windows 10 安装器会尝试在线引导安装）。

> 安装包未做商业代码签名，Windows SmartScreen 可能提示「不受信任的应用」；请核对 Release 页面提供的 SHA-256。

## 使用说明

| 操作 | 效果 |
| --- | --- |
| 单击桌宠 | 摸摸，爱心粒子 + 短暂开心表情 |
| 双击桌宠 | 打开/置前工作台 |
| 右键桌宠 | 打开工作台、开始/继续计时、静音/取消静音、退出 |
| 按住拖动 | 移动桌宠窗口 |
| 悬停在气泡上 | 暂停该条气泡的自动消失计时 |
| 气泡上的「开始」 | 直接开始对应任务；有冲突时按确认规则切换 |
| 拖动卡片到「进行中」 | 有运行中的任务时弹出切换确认 |
| 顶部计时胶囊 | 暂停 / 继续当前专注 |
| 导入 → 选择文件 | 解析草稿，逐项确认后才写入看板 |
| 设置 → 载入示例 / 重置工作区 | 恢复演示数据或清空本机数据 |

### 常用入口

- **数据位置**：`%APPDATA%\com.amber1106.capybaraluu\capybara-lulu.db`（SQLite）。设置窗口会显示实际路径。
- **托盘**：显示工作台 / 开始-暂停计时 / 静音 / 退出。关闭工作台只是隐藏，退出请用托盘或桌宠右键菜单。
- **示例文件**：[`examples/plan.md`](examples/plan.md)、[`examples/study-plan.xlsx`](examples/study-plan.xlsx)、[`examples/review-plan.docx`](examples/review-plan.docx)、[`examples/weekly-plan.ics`](examples/weekly-plan.ics)。

## 架构

```text
┌────────────────────────── WebView2 ──────────────────────────┐
│ pet window        board window              reminder window  │
│ React + R3F/Three React + dnd-kit/ECharts   React            │
│ GLB 3D 水豚       Zustand stores            timer_action      │
└───────────────┬────────────────────┬────────────────────────┘
                │ Tauri IPC (invoke)  │ Tauri events (listen)
                ▼                    ▼
┌──────────────────── Rust / Tauri 主进程 ────────────────────┐
│ 命令层 commands.rs / board_ops.rs                             │
│ 调度器 scheduler.rs   计时引擎 timer_ops.rs   日报 reporting.rs │
│ 导入 importing.rs / parsers.rs / local_parser.rs / llm.rs      │
│ SQLite (rusqlite, bundled)   设置 settings                    │
│ Windows API: 空闲时间、全局光标、托盘菜单、通知                 │
└──────────────────────────────────────────────────────────────┘
```

### 技术栈

- **桌面壳**：Tauri 2（Rust 主进程负责数据、计时、调度、文件解析与系统集成）
- **前端**：React 19 + TypeScript + Vite 8 + Tailwind CSS 4 + Zustand
- **3D**：Three.js + React Three Fiber / Drei，程序化生成 GLB；`MeshPhysicalMaterial` PBR 光滑软胶、三点柔光、接触阴影与 8 段程序动画
- **拖拽**：dnd-kit；**图表**：ECharts；**校验**：Zod
- **存储**：SQLite（rusqlite bundled），WAL 模式
- **解析**：Rust 侧 `calamine`（xlsx）、`zip` + `quick-xml`（docx）、手写 ICS/重复规则解析

### 数据库表（核心）

| 表 | 用途 |
| --- | --- |
| `kanban_cards` | 卡片本体：状态、顺序、计划/有效时长、优先级、备注、来源文档、软删除 |
| `task_instances` | 每个日期/重复展开后的实例：开始/结束、状态、有效秒数、提醒位、手动标记 |
| `timer_sessions` | 每次专注会话：运行/暂停区间、active 有效时长、暂停累计 |
| `reports` | 每日自律快照（不可变 JSON） |
| `documents` | 导入文档、mime、抽取文本、草稿 JSON |
| `reminder_triggers` | 已发出的提醒、强提醒、错过记录 |
| `settings` | 全部设置键值 |

### 关键设计

- **唯一数据源在 Rust**：看板写入串行化，前端先乐观更新再对齐服务端响应。
- **提醒幂等**：`task_instances.remind_flags` 使用位标记（预提醒/到点/强提醒/结束/迟到），每条提醒都有 `reminder_triggers` 记录。
- **补偿而非补发轰炸**：错过的多个提醒只发最晚一个；很晚才启动时标记为 late。
- **日报边界**：业务日 `04:00` 切换；23:59:50 后生成当前业务日的快照，启动时补齐缺口。
- **桌宠输入**：主进程以 35ms 周期读取全局光标，结合前端上报命中区域切换 `ignore_cursor_events`；只在悬停/气泡时接管鼠标。
- **窗口布局**：桌宠右下角贴边；工作台默认放在桌宠左侧的可用区域，避免挡住右下角卡片。工作台可自由拖动/缩放（最小 620×460）。

### 桌宠表现层与主题

桌宠表现层与业务层解耦，后续改外观只需要动这几个文件：

| 文件 | 作用 |
| --- | --- |
| `src/pet/petTheme.ts` | 颜色、材质、比例、动画、灯光、接触阴影；**唯一主题配置** |
| `scripts/model/build-model.mjs` | 读取主题比例，程序化生成官方基础造型版 GLB（40,600 三角面 / 996,736 字节，约 973 KB）；包含一体化嘴筒、贴面嘴线、张嘴/牙齿、头顶橘子与绿芽、带拇指的手臂、开口裤口与宽腿短裤 |
| `src/pet/PetModel.tsx` | 模型加载、PBR 材质替换、HeadShape 鼻吻 UV 遮罩与纵向渐变、眼睛/牙齿材质与腹部顶点渐变 |
| `src/pet/petAnimations.ts` | 保留 `PetMood` 输入，负责呼吸/摇摆/眨眼/弹跳与耳朵、橘子延迟跟随；切换闭嘴/张嘴、闭眼/开心弧线 |
| `src/pet/PetScene.tsx` | 相机、柔光三灯、接触阴影、色调映射与画布饱和度补偿 |

- 比例字段改动后运行 `npm run build:model` 重新生成 GLB；颜色、材质、灯光和动画参数在运行时直接读取。
- HeadShape 的 `UV.x` 编码鼻吻遮罩、`UV.y` 编码鼻吻上下位置，运行时用一张 `body → muzzleLight → muzzle → muzzleDeep` 的二维渐变贴图生成一体化橙色嘴筒；闭嘴/张嘴、牙齿与闭眼/开心弧线均由节点切换，不再有上眼睑节点。
- **色调映射说明**：参考视频的亮黄/亮橙在 ACES Filmic 下会被明显洗成米色，因此默认使用 `THREE.NeutralToneMapping`（`petTheme.light.toneMapping = "neutral"`）来保住配色；Neutral 仍会压淡高光色，所以在画布层加入 `saturate(1.35)`（`petTheme.light.saturation`，可调）补回参考图的鲜亮黄橙。想严格使用 ACES 时把 `toneMapping` 改成 `"aces"` 即可；曝光、三灯与接触阴影都已主题化。
- v1.3.1 只按反馈调整桌宠 3D 几何与外观；Tauri 窗口、点击穿透逻辑、看板、计时、导入、调度、日报与 IPC 均未改动。

## 开发与构建

环境要求：Node.js 22.18+（`build:model` 会直接读取 TypeScript 主题文件，因此比只运行前端需要更新的 Node；推荐 Node 24）、Rust stable、MSVC（Windows）、WebView2 Runtime。Tauri CLI 已作为前端开发依赖提供。

```powershell
npm install
npm run dev                    # 仅前端（http://localhost:1420）
npm run tauri dev              # 桌面应用开发
npm test                       # Vitest
npm run typecheck
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build            # Windows NSIS 安装包
```

重新生成资源：

```powershell
npm run build:model            # public/models/capybara-lulu.glb 与 src-tauri/resources/pets/
npm run build:icon             # 应用图标（SVG 源在 scripts/icons/）
```

仓库结构：

```text
src/                     React 前端（pet / board / reminder）
src-tauri/src/           Rust 主进程
public/models/           运行时加载的 GLB 与 manifest
scripts/model/           程序化水豚建模
scripts/icons/           图标源文件与生成脚本
examples/                可直接导入体验的示例文档
docs/screenshots/        README 截图
```

## 数据与隐私

- 默认**完全本地**：卡片、计时、日报、导入文档都在本机 SQLite 中，没有账号、云同步或遥测。
- 只有在你主动配置 LLM 后，导入时的文档文本才会发送到你配置的 OpenAI 兼容端点。API Key 以明文保存在本机 SQLite 的 settings 中，请只在不共享的个人电脑上使用。
- 示例与重置操作只会修改应用自己的数据表。
- 安装包未签名，不包含任何自动更新后端；这一点请按需扩展。

## 已验证内容

自动化与人工/系统级验证（2026-12-23 至 2026-12-25，Windows 11，2560×1600 @150%）：

- v1.3.1：`cargo test`：29 项通过；`npm test`：13 项通过；TypeScript 检查、Vite 生产构建与 Tauri 打包通过。
- v1.3.1 桌宠外观：逐张核对 8 种状态（待机、专注、暂停、打盹、被摸摸、提醒、拖拽、完成庆祝）及睁眼/闭眼/开心弧线、闭嘴/张嘴、牙齿、眨眼、爱心/粒子、Zzz 与接触阴影；嘴线/张嘴/牙齿的贴合度、耳朵/手臂贴身程度和短裤裤腿衔接按本轮反馈调整。模型共 40,600 三角面、996,736 字节（约 973 KB）。
- 以下业务与系统级验证在 v1.0.0–v1.1.0 完成，相关逻辑本轮未改动：真实 OS 鼠标验证（悬停提示、单击摸摸爱心、双击打开工作台、拖动窗口、右键原生菜单及菜单动作、150% DPI 下的窗口坐标换算，透明区域点击穿透通过 `WS_EX_TRANSPARENT` 与命中区域切换验证）；提醒（预提醒、到点提醒、到点后 1 分钟强提醒小窗、气泡与强提醒上的「开始」）；计时（启动、暂停、继续、完成、切换确认、空闲自动暂停、强制结束后重启恢复为暂停，30 秒心跳由 Rust 单测覆盖）；看板（跨列拖拽、进行中冲突确认、新建/编辑/删除、筛选、设置保存与静音）；导入（xlsx / docx / md / ics、本地文件选择器、确认导入与未来 14 天实例、OpenAI 兼容 LLM 与降级）；日报（7 天/30 天切换、日期切换、23:59:50 自动生成与启动补齐、快照不可变性由 Rust 单测覆盖）。
- 本轮测试会话处于锁屏状态，因此没有重新执行真实 OS 鼠标与桌面捕获回归；在已安装的 v1.3.1 中通过 CDP 合成指针事件验证了单击触发「被摸摸」与拖动状态，页面无报错。外观和状态切换通过实际渲染截图核对，命中、穿透与业务代码路径未改动。
- 发布产物：v1.3.1 NSIS 安装器静默安装成功，安装目录版本资源为 1.3.1，安装后的 GLB 与构建源文件 SHA-256 一致；安装后的程序可以启动，调试协议确认 `app_info.version = 1.3.1`；卸载器正常移除安装目录并保留 SQLite 用户数据。

尚未在本次自动化中覆盖：Windows 通知中心的实际弹窗/提示音展示（调用已实现并做静默失败保护）、应用长时间运行的稳定性，以及锁屏环境下的真实 OS 级输入/穿透回归。

## 范围与限制

- 当前版本包含 **M1（桌宠/看板/计时/提醒）与 M2（导入/日报）**。M3 未包含：云同步、AI 代理、照片生成 3D 模型（桌宠颜色、比例、材质、灯光与动画参数已通过 `petTheme.ts` 开放）。
- 文档导入不支持 PDF 与图片 OCR；请先导出为支持格式。
- 重复规则支持常见 `FREQ=DAILY/WEEKLY/MONTHLY/YEARLY`、`BYDAY`、`INTERVAL`、`COUNT`、`UNTIL` 等；不支持完整的 RFC 5545 所有扩展语法。
- LLM 输出仍由 Zod 与业务规则二次校验；未配置 LLM 或请求失败时会自动退回本地规则，并在导入页提示原因。
- 安装包未做商业代码签名；Windows SmartScreen 可能提示未知发布者。
- Tauri 的 WebView2 在某些被安全策略锁定的目录中可能无法启动；如遇 `Failed to setup app`，把程序移动到普通用户目录运行。
- 3D 模型共 40,600 三角面、996,736 字节（约 973 KB），未做 Draco 压缩；程序化路径优先保留圆润轮廓、平滑旋转体、一体化嘴筒细节、手臂拇指与头顶小绿芽，因此高于最初方案里 ≤15k 面的目标。静止 5 秒后 UI 降到 15fps，窗口隐藏时暂停渲染；如需更低面数，可调整 `scripts/model/build-model.mjs` 的分段参数重新生成。
- 本轮只按反馈调整桌宠 3D 几何与外观；应用图标、窗口/托盘图标和看板 UI 仍沿用 v1.0.0（因此桌面效果图左上角应用图标仍是旧版造型）。

## 致谢

水豚噜噜的 3D 模型与图标由本仓库脚本程序化生成。感谢 Tauri、Three.js、React Three Fiber、dnd-kit、ECharts、Rust 与 SQLite 开源社区。

## License

[MIT](LICENSE) © 2026 Amber11-06
