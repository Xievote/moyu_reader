# 静读 · Novel Reader

> 一款**纯本地**的 Windows 小说阅读器：导入 TXT / EPUB / MD 自动分章，记住每本书的阅读进度，一键进入「摸鱼模式」把窗口变成完全透明，只留下正文浮在桌面上。
>
> 无后端、无数据库服务、无账号、无网络请求，所有数据都留在本机。

---

## 目录

- [一、快速开始](#一快速开始)
- [二、功能一览](#二功能一览)
- [三、摸鱼模式](#三摸鱼模式)
- [四、系统托盘：关闭窗口不退出](#四系统托盘关闭窗口不退出)
- [五、从源码运行](#五从源码运行)
- [六、数据与隐私](#六数据与隐私)
- [七、目录结构](#七目录结构)
- [八、自检与验证](#八自检与验证)
- [九、常见问题](#九常见问题)
- [十、已知限制](#十已知限制)

---

## 一、快速开始

本项目**以源码方式分发**：仓库里不含 `node_modules`，也不提供预编译 exe。准备好 Node.js 20+ 后，三步即可启动：

```bash
git clone https://github.com/Xievote/moyu_reader.git
cd moyu_reader
npm install
npm start
```

- 首次 `npm install` 需要联网（会下载约 150 MB 的 Electron 运行时）；**之后全程离线可用**。
- 不需要安装或启动任何后端服务、数据库、Python 环境，也不需要账号、API Key 或登录。
- 启动后点「载入示例」即可体验章节目录、进度恢复、搜索、书签和摸鱼模式，无需先导入文件。

### 三种启动方式

| 方式 | 命令 / 操作 | 适用场景 |
|---|---|---|
| **后台独立启动**（推荐） | `npm start` | 命令立即返回，静读完全脱离终端；**关闭 PowerShell / 终端窗口后主窗口与托盘照常运行** |
| **双击启动** | 双击项目根目录的 `start-hidden.vbs` | 连终端都不用开，无控制台黑框，直接进桌面 |
| **前台调试** | `npm run dev` | 终端保持占用并能看到日志；此模式下关闭终端会一并结束程序 |

> `npm start` 走的是 `scripts/launch.js`：以 `detached + stdio:'ignore'` 启动 Electron（Windows 上等价于 `DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP`，子进程不继承父控制台），启动器随即退出、npm 立即结束。因此关闭控制台时广播的 `CTRL_CLOSE_EVENT` 不会波及静读。详见 [第九节](#九常见问题)。
>
> 需要排查启动问题时可打开日志：`JINGDU_LOG=1 npm start`（PowerShell：`$env:JINGDU_LOG="1"; npm start`），输出写到 `logs/electron.log`。

---

## 二、功能一览

**基础能力**

- 导入 `TXT / EPUB / MD / Markdown / HTML / LOG`，支持多选与拖拽
- 自动识别章节目录：TXT/MD 用正则识别「第X章 / 卷 / 序」等，EPUB 读取原生 nav/ncx
- 编码自动识别：UTF-8、GBK/GB18030、Big5、Shift-JIS、EUC-KR、UTF-16 BOM；识别不准可手动指定编码重试
- 每本书独立保存「当前章节 + 章内滚动位置 + 阅读百分比 + 最后阅读时间」，下次打开自动恢复
- 解析失败逐文件提示，损坏的 EPUB 会明确报错，不会静默跳过

**阅读体验**

- 书架管理：卡片封面、进度百分比、最近阅读排序、重新解析、移除
- 章节目录：可过滤、点击跳转、标注目录来源
- 全文搜索：跨章节检索、结果摘要、点击定位并高亮
- 书签：记录章节 / 滚动位置 / 摘要，列表跳转与删除
- 排版设置：字号、字体、行距、字距、段距、正文宽度
- 四套主题：浅色 / 羊皮纸 / 深色 / 夜间（纯黑）
- 内置示例书 + 粘贴文本建书，不导入文件也能体验全部功能

**摸鱼模式**

- 窗口背景**真正透明**（原生无边框透明窗口，不是网页里的假透明）
- 只保留正文与必要操作按钮，其余区域完全透到桌面 / 其他软件
- 透明度 15%–100% 可调、置顶、鼠标穿透、工具条 3 秒自动隐藏
- 老板键瞬间隐藏、`Esc` 一键恢复、全局快捷键

**桌面特性**

- 无边框自定义标题栏、窗口位置记忆、单实例（重复打开只恢复已有窗口）
- **关闭窗口最小化到系统托盘**，程序不退出（见 [第四节](#四系统托盘关闭窗口不退出)）

---

## 三、摸鱼模式

窗口创建时就是 `transparent: true + frame: false`，正常模式由 CSS 绘制不透明底色；一键切换后隐藏所有面板、标题栏、底栏，主进程同步设置窗口透明度、置顶与鼠标穿透。实测截图里 **98.3% 的像素是透明的**，只有文字和按钮不透明。

| 快捷键 | 作用 |
|---|---|
| `Ctrl + Alt + Q` | 进入 / 退出摸鱼模式 |
| `Ctrl + Alt + H` | 老板键：瞬间隐藏 / 显示窗口 |
| `Ctrl + Alt + C` | 切换鼠标穿透（窗口不再响应点击） |
| `Ctrl + Alt + -` / `Ctrl + Alt + =` | 降低 / 提高透明度 |
| `Esc` | 退出摸鱼 / 关闭面板 / 返回书架 |

设置面板里还有透明度滑块、「工具条自动隐藏」与「默认开启鼠标穿透」开关。

> 提示：开启鼠标穿透后窗口不再接收点击，请用 `Ctrl+Alt+C` 或 `Ctrl+Alt+Q` 关闭。

---

## 四、系统托盘：关闭窗口不退出

点标题栏的 **×** 或按 `Ctrl+Alt+H`，窗口会**隐藏到系统托盘**，程序继续在后台运行，阅读进度会自动落盘。

- **恢复**：双击托盘图标；或右键 → 「显示静读」；或再次 `npm start`
- **真正退出**：右键托盘图标 → 「退出静读」
- 托盘右键菜单还能直接「切换摸鱼模式」「老板键（立即隐藏）」
- 首次隐藏会弹一次气泡提示；隐藏期间任务栏图标也会一并隐藏

> 注意：因为关闭窗口不再退出程序，想彻底结束请在托盘右键选「退出静读」，或用任务管理器结束进程。

---

## 五、从源码运行

### 需要什么

| 项 | 版本 | 说明 |
|---|---|---|
| Node.js | 20+ | 运行与开发都需要 |
| npm | 随 Node 附带 | 包管理 |
| Windows | 10 / 11 x64 | 主要验证平台，摸鱼透明窗口在 Windows 上表现最佳 |

### 国内网络加速

Electron 的 npm 包在安装时会从 GitHub 下载二进制，国内常超时。任选一种：

```bash
# 方案 1：临时环境变量（推荐，Git Bash）
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install

# 方案 2：PowerShell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"; npm install

# 方案 3：npm 换源
npm config set registry https://registry.npmmirror.com
```

如果 `npm install` 后 `node_modules/electron/dist/electron.exe` 仍然缺失，可手动下载并解压：

```bash
# 下载 https://cdn.npmmirror.com/binaries/electron/45.5.0/electron-v45.5.0-win32-x64.zip
# 解压到 node_modules/electron/dist，并把 "electron.exe" 写入 node_modules/electron/path.txt
```

### 常用命令

| 命令 | 作用 |
|---|---|
| `npm start` | 后台独立启动阅读器（立即返回，可安全关闭终端） |
| `npm run dev` | 前台启动，保留日志用于调试（关闭终端会结束程序） |
| `npm run verify` | 解析内核自检（编码 / 分章 / EPUB / 文件服务，40 项） |
| `npm run smoke` | Electron 端到端自检（目录 / 进度恢复 / 搜索 / 设置弹窗 / 摸鱼 / 托盘） |
| `npm run icon` | 重新生成 `assets/icon.png`（零依赖，纯 Python 手写 PNG） |

---

## 六、数据与隐私

- **全部数据在本机**：书籍正文、章节、进度、书签、设置都存在 Chromium 的 IndexedDB 中；窗口位置写在 `window-bounds.json`
- **数据目录**：`%APPDATA%\jingdu-novel-reader\`（删除该目录会清空书架，请自行备份重要书籍原文件）
- **零网络请求**：应用不发起任何外部请求，不上传文件、不统计、不埋点

---

## 七、目录结构

```
my_reader/
├── package.json              # 依赖与 npm 脚本
├── README.md
├── start-hidden.vbs          # 双击后台启动（无控制台窗口）
├── assets/
│   └── icon.png              # 应用 / 托盘图标
├── scripts/
│   ├── launch.js             # 独立启动器：detached 启动 Electron 后立即退出
│   ├── gen_icon.py           # 零依赖图标生成器
│   └── verify.js             # 解析内核自检
├── src/
│   ├── main/
│   │   ├── main.js           # 窗口、托盘、IPC、全局快捷键、生命周期
│   │   └── fileService.js    # 真实磁盘读取、逐文件错误隔离、编码覆盖
│   ├── preload/
│   │   └── preload.js        # contextBridge 白名单桥接（隔离渲染层）
│   ├── renderer/
│   │   ├── index.html
│   │   ├── css/style.css
│   │   └── js/
│   │       ├── app.js        # 界面逻辑、阅读、设置、摸鱼
│   │       ├── db.js         # IndexedDB 封装
│   │       └── sample.js     # 内置示例书
│   └── shared/
│       └── parser.js         # 共享解析内核（编码识别 / 分章 / EPUB / Markdown）
```

分层：主进程负责文件与窗口，渲染进程只负责 UI，二者通过 `preload.js` 的白名单通道通信，`nodeIntegration: false`、`contextIsolation: true`。

---

## 八、自检与验证

```bash
npm run verify    # 40/40：UTF-8/GBK/Big5/UTF-16、MD 标题、EPUB nav+ncx、损坏文件报错、XSS 防护、文件服务错误隔离
npm run smoke     # RESULT OK：6 章目录、进度恢复 ratio=0.6、搜索命中、设置弹窗 × 可关闭、摸鱼透明度、托盘常驻
```

`npm run smoke` 会用独立临时数据目录启动真实窗口并跑完整链路，不会污染你的书架。

---

## 九、常见问题

**Q：导入 TXT 后全是乱码？**
在导入结果里点「指定编码重试」，手动选 GBK / GB18030 / Big5。自动识别对短文件或混合编码文本可能判断失误。

**Q：EPUB 导入后没有内容 / 报错？**
只提取纯文本。图片型 PDF 转的 EPUB、DRM 加密书籍会明确报错，不会静默失败。

**Q：点了 × 程序怎么还在？**
这是设计：关闭 = 最小化到托盘。右键托盘 → 「退出静读」才是真正退出。

**Q：关掉 PowerShell 后静读会跟着退出吗？**
用 `npm start` 时**不会**。启动器已把 Electron 与终端控制台解耦，命令返回后即可安全关闭窗口，主窗口、系统托盘和阅读进度都不受影响。
只有 `npm run dev`（前台调试）例外：它刻意保留控制台关联以便看日志，关闭终端会结束程序。
原理：Windows 关闭控制台窗口时会向所有附着进程广播 `CTRL_CLOSE_EVENT`；`detached` 启动的进程不继承父控制台，收不到这个事件。

**Q：托盘图标找不到？**
可能被 Windows 收进任务栏的「^ 显示隐藏的图标」里，拖出来即可；也可按 `Ctrl+Alt+H` 恢复窗口。

**Q：在某些集成终端里启动报 `app is undefined` / 一闪而过？**
环境里注入了 `ELECTRON_RUN_AS_NODE=1`，会让 Electron 退化成纯 Node。`npm start` 与 `start-hidden.vbs` 已在启动前自动清除该变量，普通终端和这类环境都能直接用。
只有走 `npm run dev` 前台调试时才需要手动处理：

```bash
env -u ELECTRON_RUN_AS_NODE npm run dev     # Git Bash
```

**Q：为什么不用网页做？**
「窗口背景完全透明并透到桌面 / 其他软件」只有原生无边框透明窗口能做到，网页里的 CSS 透明最多透到浏览器白底。

---

## 十、已知限制

- EPUB 仅提取文字，不还原复杂排版、插图与样式
- 源码可跨平台 `npm start`，但无边框透明窗口（摸鱼模式）的实际表现以 Windows 为准
- 仓库暂未指定开源许可证；若要正式开源，请补充 `LICENSE` 文件

---

<div align="center">

**静读** · 本地、离线、安静地读

</div>
