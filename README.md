# 静读 · Novel Reader

> 一款**纯本地**的 Windows 小说阅读器：导入 TXT / EPUB / MD 自动分章，记住每本书的阅读进度，一键进入「摸鱼模式」把窗口变成完全透明，只留下正文浮在桌面上。
>
> 无后端、无数据库服务、无账号、无网络请求，所有数据都留在本机。

---

## 目录

- [一、上传到 GitHub 后，别人能直接使用吗？](#一上传到-github-后别人能直接使用吗)
- [二、功能一览](#二功能一览)
- [三、三种使用方式](#三三种使用方式)
- [四、摸鱼模式](#四摸鱼模式)
- [五、系统托盘：关闭窗口不退出](#五系统托盘关闭窗口不退出)
- [六、打包成 exe](#六打包成-exe)
- [七、从源码运行（开发者）](#七从源码运行开发者)
- [八、数据与隐私](#八数据与隐私)
- [九、目录结构](#九目录结构)
- [十、自检与验证](#十自检与验证)
- [十一、常见问题](#十一常见问题)
- [十二、已知限制](#十二已知限制)

---

## 一、上传到 GitHub 后，别人能直接使用吗？

**一句话：拿 exe 的人可以直接用，拿源码的人不能直接双击用。而且——任何人都不需要下载任何"服务"。**

### 需要下载哪些服务？

**一个都不需要。** 这是一个 Electron 桌面应用，不是网站，也不是客户端 + 服务端架构：

| 常被误以为需要 | 实际 |
|---|---|
| Node.js / npm | ❌ 用打包好的 exe 不需要（运行时已打进 exe） |
| MySQL / Redis / 后端服务 | ❌ 完全没有 |
| Python / 运行环境 | ❌ 没有 |
| 注册账号 / 登录 / API Key | ❌ 没有 |
| 联网 | ❌ 安装后全程离线可用 |
| 数据库 | ❌ 只有本机浏览器内置的 IndexedDB 文件 |

也就是说：**把 exe 发给别人，对方在 Windows 10/11 x64 上双击就能看书**，跟发一个普通软件没区别。

### 三种角色的区别

| 使用方式 | 需要预先安装什么 | 首次要联网吗 | 怎么启动 |
|---|---|---|---|
| **便携版 exe**（推荐给别人） | 无，Windows 10/11 64 位即可 | 否 | 双击 `JingDu-1.0.0-Portable.exe` |
| **安装包 exe** | 无 | 否 | 安装后双击桌面「静读」 |
| **clone 源码自己跑** | Node.js 20+ 与 npm（**仅开发需要**） | 是，`npm install` 要下载 Electron | `npm start` |

> ⚠️ 关键点：`node_modules/` 不会上传到 GitHub（已被 `.gitignore` 排除），而里面包含约 150 MB 的 Electron 运行时。所以**只 clone 源码是跑不起来的**，必须执行一次 `npm install`。
>
> 国内网络直连 GitHub 下载 Electron 经常失败，需要配置镜像，命令见 [第七节](#七从源码运行开发者)。

### 给别人最省事的做法

1. 在本机执行 `npm run dist` 生成 exe（见 [第六节](#六打包成-exe)）；
2. 把 `dist/JingDu-1.0.0-Portable.exe` 上传到仓库的 **Releases**；
3. 别人打开 **<https://github.com/Xievote/moyu_reader/releases/latest>** 下载 `JingDu-*-Portable.exe`，双击即可，不需要看下面任何开发命令。

> 仓库本身只放源码（约几十 KB），exe 这类大文件放在 Release 附件里，避免拖慢 clone。若 fork 后重新打包，记得同步更新 Release 附件。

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
- **关闭窗口最小化到系统托盘**，程序不退出（见 [第五节](#五系统托盘关闭窗口不退出)）

---

## 三、三种使用方式

### 方式 A：直接双击 exe（推荐，零依赖）

```
下载 JingDu-1.0.0-Portable.exe → 双击 → 点「载入示例」或「导入书籍」
```

首次运行 Windows 可能弹出 SmartScreen「未知发布者」，点 **更多信息 → 仍要运行** 即可（未购买代码签名证书，属正常现象）。

### 方式 B：安装版

双击 `JingDu-1.0.0-Setup.exe`，可选安装目录、自动创建桌面快捷方式。

### 方式 C：源码运行（开发 / 调试）

```bash
npm install
npm start
```

---

## 四、摸鱼模式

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

## 五、系统托盘：关闭窗口不退出

点标题栏的 **×** 或按 `Ctrl+Alt+H`，窗口会**隐藏到系统托盘**，程序继续在后台运行，阅读进度会自动落盘。

- **恢复**：双击托盘图标；或右键 → 「显示静读」；或再次双击 exe
- **真正退出**：右键托盘图标 → 「退出静读」
- 托盘右键菜单还能直接「切换摸鱼模式」「老板键（立即隐藏）」
- 首次隐藏会弹一次气泡提示；隐藏期间任务栏图标也会一并隐藏

> 注意：因为关闭窗口不再退出程序，想彻底结束请在托盘右键选「退出静读」，或用任务管理器结束进程。

---

## 六、打包成 exe

已配置 [electron-builder](https://www.electron.build/)，一条命令产出两种 Windows 安装包：

```bash
npm run dist          # 生成 portable 单文件 exe + NSIS 安装包
npm run dist:dir      # 只生成 win-unpacked 目录，用于快速验证（不压缩）
```

产物位于 `dist/`：

| 文件 | 说明 |
|---|---|
| `JingDu-1.0.0-Portable.exe` | **便携单文件**，双击即用，不写注册表、不装依赖 |
| `JingDu-1.0.0-Setup.exe` | 标准安装包，可创建桌面快捷方式 |
| `win-unpacked/` | 解压后的程序目录，调试用 |

打包配置在 `package.json` 的 `build` 字段：

- `electronDist: "node_modules/electron/dist"` —— 直接复用本机已解压的 Electron，**不再从 GitHub 重复下载** 150 MB
- `icon: "assets/icon.png"` —— 应用 / 托盘 / exe 图标（`python scripts/gen_icon.py` 零依赖重新生成）
- `asar: true` —— 源码打包进 `app.asar`
- `dependencies` 中只保留运行时真正需要的 `jszip` 与 `iconv-lite`

**国内网络打包**（下载 NSIS / 签名工具失败时）：

```bash
# PowerShell
$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
npm run dist

# Git Bash / macOS / Linux
ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/ npm run dist
```

### 一键发布到 GitHub Releases

打包后把 exe 发到 Release，别人就能直接下载（仓库地址从 `git remote` 自动解析，版本号读 `package.json`）：

```bash
python scripts/upload_release.py dist/JingDu-1.0.0-Portable.exe dist/JingDu-1.0.0-Setup.exe
```

脚本是幂等的：同名附件已存在会跳过，可重复运行。它需要 Python 3、GitHub 令牌已保存在 Git 凭据管理器中（先成功 `git push` 一次即可），令牌只在内存中读取、不写入文件也不打印。

---

## 七、从源码运行（开发者）

### 需要什么

| 项 | 版本 | 说明 |
|---|---|---|
| Node.js | 20+ | 仅开发/源码运行需要；用 exe 的人不需要 |
| npm | 随 Node 附带 | 包管理 |
| Windows | 10 / 11 x64 | 当前只打包 Windows 目标 |

```bash
git clone https://github.com/Xievote/moyu_reader.git
cd moyu_reader
npm install
npm start
```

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
| `npm start` | 启动阅读器 |
| `npm run verify` | 解析内核自检（编码 / 分章 / EPUB / 文件服务，40 项） |
| `npm run smoke` | Electron 端到端自检（目录 / 进度恢复 / 搜索 / 摸鱼 / 托盘） |
| `npm run icon` | 重新生成 `assets/icon.png` |
| `npm run dist` | 打包 exe |

---

## 八、数据与隐私

- **全部数据在本机**：书籍正文、章节、进度、书签、设置都存在 Chromium 的 IndexedDB 中，位于应用数据目录；窗口位置写在 `window-bounds.json`
- **零网络请求**：应用不发起任何外部请求，不上传文件、不统计、不埋点
- **数据目录**：
  - 打包版：`%APPDATA%\静读\`
  - 源码运行版：`%APPDATA%\jingdu-novel-reader\`
  - ⚠️ 两者**不互通**。从 `npm start` 换成 exe 后书架会是空的；如需迁移，把旧目录整体复制到新目录即可
- 卸载 / 删除数据目录会清空书架，请自行备份重要书籍原文件

---

## 九、目录结构

```
my_reader/
├── package.json              # 依赖、脚本、electron-builder 配置
├── README.md
├── assets/
│   └── icon.png              # 应用 / 托盘 / exe 图标
├── scripts/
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
└── dist/                     # 打包产物（.gitignore 已排除）
```

分层：主进程负责文件与窗口，渲染进程只负责 UI，二者通过 `preload.js` 的白名单通道通信，`nodeIntegration: false`、`contextIsolation: true`。

---

## 十、自检与验证

```bash
npm run verify    # 40/40：UTF-8/GBK/Big5/UTF-16、MD 标题、EPUB nav+ncx、损坏文件报错、XSS 防护、文件服务错误隔离
npm run smoke     # RESULT OK：6 章目录、进度恢复 ratio=0.6、搜索命中、摸鱼透明度、托盘创建
```

`npm run smoke` 会用独立临时数据目录启动真实窗口并跑完整链路，不会污染你的书架。

---

## 十一、常见问题

**Q：双击 exe 提示「Windows 已保护你的电脑」？**
未购买代码签名证书，点「更多信息 → 仍要运行」。或者用 `Setup.exe` 安装版。

**Q：导入 TXT 后全是乱码？**
在导入结果里点「指定编码重试」，手动选 GBK / GB18030 / Big5。自动识别对短文件或混合编码文本可能判断失误。

**Q：EPUB 导入后没有内容 / 报错？**
只提取纯文本。图片型 PDF 转的 EPUB、DRM 加密书籍会明确报错，不会静默失败。

**Q：点了 × 程序怎么还在？**
这是设计：关闭 = 最小化到托盘。右键托盘 → 「退出静读」才是真正退出。

**Q：托盘图标找不到？**
可能被 Windows 收进任务栏的「^ 显示隐藏的图标」里，拖出来即可；也可按 `Ctrl+Alt+H` 恢复窗口。

**Q：换个 exe 版本后书架空了？**
见 [第八节](#八数据与隐私)，打包版与源码版数据目录不同。

**Q：在某些集成终端里 `npm start` 报 `app is undefined`？**
环境里注入了 `ELECTRON_RUN_AS_NODE=1`，会让 Electron 退化成 Node。去掉即可：

```bash
env -u ELECTRON_RUN_AS_NODE npm start     # Git Bash
```

普通 Windows 终端 / PowerShell 没有这个变量，直接 `npm start` 就行。

**Q：为什么不用网页做？**
「窗口背景完全透明并透到桌面 / 其他软件」只有原生无边框透明窗口能做到，网页里的 CSS 透明最多透到浏览器白底。

---

## 十二、已知限制

- 目前只打包 **Windows x64**（源码可在其他平台 `npm start`，但透明窗口行为以 Windows 为准）
- EPUB 仅提取文字，不还原复杂排版、插图与样式
- 未做代码签名，首次运行会有 SmartScreen 提示
- 仓库暂未指定开源许可证；若要正式开源，请补充 `LICENSE` 文件
- 便携版首次启动会自解压到临时目录，比安装版慢 1–2 秒

---

<div align="center">

**静读** · 本地、离线、安静地读

</div>
