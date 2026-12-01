'use strict';
/**
 * 独立启动器：让静读脱离启动它的终端 / 控制台运行。
 *
 * 背景（Windows）：
 *   直接 `electron .` 时，Electron 会继承父进程（npm → PowerShell）的控制台。
 *   关闭 PowerShell 窗口时，控制台宿主会向所有附着进程广播 CTRL_CLOSE_EVENT，
 *   默认动作是终止进程 —— 于是阅读器主窗口和系统托盘一起被杀掉。
 *
 * 做法：
 *   用 detached + stdio:'ignore' 启动 Electron。Windows 上 detached 等价于
 *   DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP，子进程不继承父控制台，
 *   因此收不到 CTRL_CLOSE_EVENT；随后本启动器 unref 并立即退出，npm 也随之结束，
 *   整条控制台进程链被彻底切断。之后关闭任何终端都不影响静读。
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const IS_WIN = process.platform === 'win32';

function resolveElectronExe() {
  const pkgDir = path.join(ROOT, 'node_modules', 'electron');
  const pathTxt = path.join(pkgDir, 'path.txt');
  const candidates = [];
  if (fs.existsSync(pathTxt)) {
    const rel = fs.readFileSync(pathTxt, 'utf8').trim();
    candidates.push(path.join(pkgDir, rel));
    // path.txt 通常只写文件名，二进制实际位于 dist/ 下
    candidates.push(path.join(pkgDir, 'dist', rel));
  }
  candidates.push(path.join(pkgDir, 'dist', IS_WIN ? 'electron.exe' : 'electron'));
  candidates.push(path.join(pkgDir, 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron'));
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('未找到 Electron 可执行文件，请先运行 npm install');
}

function buildStdio() {
  // 默认完全不持有任何控制台 / 管道句柄；设 JINGDU_LOG=1 可把输出写到日志文件便于排障
  if (!process.env.JINGDU_LOG) return 'ignore';
  try {
    const logDir = path.join(ROOT, 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const fd = fs.openSync(path.join(logDir, 'electron.log'), 'a');
    return ['ignore', fd, fd];
  } catch (e) {
    return 'ignore';
  }
}

function main() {
  const exe = resolveElectronExe();
  const args = [ROOT].concat(process.argv.slice(2)); // 透传额外参数（如 --smoke）

  const env = Object.assign({}, process.env);
  // 某些 IDE / 沙箱会注入该变量，使 Electron 以纯 Node 模式启动后静默退出。
  // 独立启动后没有终端可看报错，必须在这里清掉。
  delete env.ELECTRON_RUN_AS_NODE;

  const child = spawn(exe, args, {
    cwd: ROOT,
    env,
    detached: true,    // 父进程退出后继续运行；Windows 下不继承父控制台
    stdio: buildStdio(),
    windowsHide: true  // 不额外弹出控制台窗口
  });

  if (!child.pid) {
    console.error('[静读] 启动失败：无法创建 Electron 进程。');
    process.exit(1);
  }
  child.on('error', (err) => {
    console.error('[静读] 启动失败：' + err.message);
    process.exit(1);
  });
  child.unref();

  console.log('静读已在后台独立启动 (PID ' + child.pid + ')。');
  console.log('现在可以关闭本终端窗口，程序与系统托盘会继续运行。');
  console.log('需要查看启动日志时用前台命令：npm run dev');
  // 不等待子进程：主动结束，让 npm / PowerShell 立即返回，彻底切断控制台关联
}

try {
  main();
} catch (e) {
  console.error('[静读] ' + e.message);
  process.exit(1);
}
