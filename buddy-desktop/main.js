const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const cp = require('child_process');

const DATA_FILE = path.join(app.getPath('userData'), 'buddy-accounts.json');
const PROFILES_DIR = path.join(app.getPath('userData'), 'profiles');
const DEBUG_LOG = path.join(app.getPath('userData'), 'launch-debug.log');
let consoleWindow = null;
const alreadyElevated = process.argv.includes('--buddy-elevated');

function debugLog(msg) {
  try {
    fs.appendFileSync(DEBUG_LOG, new Date().toISOString() + ' ' + msg + '\n');
  } catch (e) { /* ignore */ }
}

function loadData() {
  try {
    if (!fs.existsSync(DATA_FILE)) return { accounts: [], theme: 'light', clientPath: '' };
    const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return { accounts: d.accounts || [], theme: d.theme || 'light', clientPath: d.clientPath || '' };
  } catch (e) {
    return { accounts: [], theme: 'light', clientPath: '' };
  }
}

function saveData(data) {
  try {
    const dir = path.dirname(DATA_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
  } catch (e) {
    console.error('保存数据失败:', e);
  }
}

function findWorkBuddyExe() {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const roots = [
    path.join(local, 'Programs', 'WorkBuddy'),
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'WorkBuddy') : '',
    process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'WorkBuddy') : '',
  ].filter(Boolean);
  for (const root of roots) {
    const launcher = path.join(root, 'WorkBuddy.exe');
    if (fs.existsSync(launcher)) return launcher;
    const versionsDir = path.join(root, 'versions');
    if (fs.existsSync(versionsDir)) {
      try {
        const dirs = fs.readdirSync(versionsDir).sort().reverse();
        for (const d of dirs) {
          const appExe = path.join(versionsDir, d, 'WorkBuddy-app.exe');
          if (fs.existsSync(appExe)) return appExe;
        }
      } catch (e) { /* ignore */ }
    }
  }
  return '';
}

// 由账号 id 生成一个稳定的实例编号（避开默认实例）
function instanceNumberFor(id) {
  let h = 0;
  const s = String(id);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return 1000 + (h % 8000);
}
function safeId(id) {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'acct';
}

function profilePaths(id) {
  const key = safeId(id);
  const profileDir = path.join(PROFILES_DIR, key);
  return {
    key,
    profileDir,
    userDataDir: path.join(profileDir, 'userdata'),
    configDir: path.join(profileDir, 'config'),
    homeDir: path.join(profileDir, 'home'),
  };
}

// 只读取目录名，不读取任何凭证：官方把登录身份存成 storage/user-<uid>-personal
function readBoundUid(id) {
  const { configDir } = profilePaths(id);
  const storageDir = path.join(configDir, 'storage');
  try {
    if (!fs.existsSync(storageDir)) return '';
    const names = fs.readdirSync(storageDir);
    for (const n of names) {
      const m = /^user-([0-9a-zA-Z-]+)-personal$/.exec(n);
      if (m) return m[1];
    }
  } catch (e) { /* ignore */ }
  return '';
}

// Windows 下按我们传入的标记找到已经打开的同账号窗口，避免每次点击都多开一个
function findAccountWindowPid(key, userDataDir) {
  if (process.platform !== 'win32') return 0;
  const needle = userDataDir || key;
  const script = [
    '$p = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*' + needle + '*" }',
    'foreach ($id in $p.ProcessId) { try { $proc = Get-Process -Id $id -ErrorAction Stop; if ($proc.MainWindowHandle -ne 0) { $proc.Id; break } } catch {} }',
  ].join('; ');
  try {
    const out = cp.execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8', timeout: 6000, stdio: ['ignore', 'pipe', 'ignore'],
    });
    return parseInt(String(out).trim(), 10) || 0;
  } catch (e) {
    return 0;
  }
}

function focusPid(pid) {
  if (!pid || process.platform !== 'win32') return false;
  try {
    const script = '$ws = New-Object -ComObject WScript.Shell; $ws.AppActivate(' + pid + ') | Out-Null';
    cp.execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8', timeout: 6000, stdio: ['ignore', 'pipe', 'ignore'],
    });
    return true;
  } catch (e) {
    return false;
  }
}

function psQuote(v) {
  return "'" + String(v).replace(/'/g, "''") + "'";
}

function isRunningAsAdmin() {
  if (process.platform !== 'win32') return true;
  try {
    cp.execFileSync('net', ['session'], { stdio: 'ignore', timeout: 3000 });
    return true;
  } catch (e) {
    return false;
  }
}

// 以管理员权限启动官方客户端。
// 关键：必须先把 PowerShell 自身提权，再在“已提权的 PowerShell”里设置隔离变量并启动 WorkBuddy。
// 如果只在普通 PowerShell 里设变量再对 exe 用 -Verb RunAs，UAC 提权后变量不会继承，
// 会导致所有账号退回同一个全局登录态，且被单实例锁合成一个窗口。
function launchWorkBuddyElevated(exe, env, args) {
  const inner = [
    '$env:ELECTRON_RUN_AS_NODE=$null',
    '$env:HTTPS_PROXY=$null',
    '$env:https_proxy=$null',
    '$env:HTTP_PROXY=$null',
    '$env:http_proxy=$null',
  ];
  const custom = [
    'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
    'WORKBUDDY_INSTANCE_NUMBER', 'WORKBUDDY_USER_DATA_DIR', 'WORKBUDDY_CONFIG_DIR',
  ];
  for (const k of custom) {
    if (env[k] !== undefined) inner.push('$env:' + k + '=' + psQuote(env[k]));
  }
  inner.push('Start-Process -FilePath ' + psQuote(exe) +
    ' -ArgumentList @(' + args.map(psQuote).join(',') + ') -PassThru | Out-Null');

  const innerScript = inner.join('; ');
  const encoded = Buffer.from(innerScript, 'utf16le').toString('base64');
  const outer = 'Start-Process -FilePath ' + psQuote('powershell.exe') +
    ' -ArgumentList @(\'-NoProfile\',\'-NonInteractive\',\'-EncodedCommand\',' + psQuote(encoded) +
    ') -Verb RunAs -PassThru | Out-Null';

  debugLog('elevate inner: ' + innerScript);
  debugLog('elevate outer: ' + outer);
  try {
    const out = cp.execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', outer], {
      encoding: 'utf8',
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    debugLog('elevate ok: ' + String(out).trim());
    return { ok: true };
  } catch (e) {
    const err = String((e.stderr || e.stdout || e.message || '')).trim();
    debugLog('elevate failed: ' + err);
    return { ok: false, msg: err };
  }
}

// 点账号卡片：已经打开就切到那个窗口；没打开才启动该账号专属的官方客户端实例。
// 登录态仍由官方客户端保存在自己的目录里；本程序不读取、不注入任何凭证。
function launchAccount(id, name) {
  const d = loadData();
  const exe = d.clientPath || findWorkBuddyExe();
  if (!exe || !fs.existsSync(exe)) {
    return { ok: false, msg: '未找到 WorkBuddy 客户端，请在「关于」页指定 exe 路径' };
  }
  try {
    const { key, profileDir, userDataDir, configDir, homeDir } = profilePaths(id);
    const existingPid = findAccountWindowPid(key, userDataDir);
    if (existingPid) {
      focusPid(existingPid);
      return { ok: true, reused: true, pid: existingPid, uid: readBoundUid(id), profile: profileDir };
    }

    fs.mkdirSync(userDataDir, { recursive: true });
    fs.mkdirSync(configDir, { recursive: true });
    fs.mkdirSync(path.join(homeDir, 'AppData', 'Local'), { recursive: true });
    fs.mkdirSync(path.join(homeDir, 'AppData', 'Roaming'), { recursive: true });

    // 关键：清空从父进程继承的 ELECTRON_RUN_AS_NODE，否则官方客户端会以 node 模式启动而崩溃
    const childEnv = Object.assign({}, process.env);
    delete childEnv.ELECTRON_RUN_AS_NODE;
    delete childEnv.HTTPS_PROXY;
    delete childEnv.https_proxy;
    delete childEnv.HTTP_PROXY;
    delete childEnv.http_proxy;

    // WorkBuddy 把登录态写死在 os.homedir() 推导出的 CodeBuddyExtension/auth 目录，
    // 不按 --user-data-dir 隔离。给每个账号一个独立 USERPROFILE，登录态才会真正分开。
    const drive = path.parse(homeDir).root;
    childEnv.USERPROFILE = homeDir;
    childEnv.HOMEDRIVE = drive;
    childEnv.HOMEPATH = homeDir.slice(drive.length);
    childEnv.APPDATA = path.join(homeDir, 'AppData', 'Roaming');
    childEnv.LOCALAPPDATA = path.join(homeDir, 'AppData', 'Local');

    childEnv.WORKBUDDY_INSTANCE_NUMBER = String(instanceNumberFor(id));
    childEnv.WORKBUDDY_USER_DATA_DIR = userDataDir;
    childEnv.WORKBUDDY_CONFIG_DIR = configDir;

    const args = [
      '--user-data-dir=' + userDataDir,
      '--buddy-account=' + key,
    ];
    if (process.platform === 'win32' && !alreadyElevated && !isRunningAsAdmin()) {
      const r = launchWorkBuddyElevated(exe, childEnv, args);
      debugLog('launch-account ' + id + ' elevated=' + JSON.stringify(r));
      if (!r.ok) return { ok: false, msg: '管理员启动失败：' + r.msg };
    } else {
      debugLog('launch-account ' + id + ' direct spawn exe=' + exe);
      const child = cp.spawn(exe, args, {
        env: childEnv,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
    }
    return { ok: true, reused: false, path: exe, profile: profileDir, uid: readBoundUid(id) };
  } catch (e) {
    return { ok: false, msg: '启动失败：' + e.message };
  }
}

function createConsoleWindow() {
  consoleWindow = new BrowserWindow({
    width: 1080,
    height: 820,
    minWidth: 760,
    minHeight: 560,
    title: 'Buddy Desktop · 多账号签到控制台',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  consoleWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  consoleWindow.on('closed', () => { consoleWindow = null; });
}

// 双击 exe 直接请求管理员权限：先提权 PowerShell，再由它启动管理员版控制台。
// --buddy-elevated 用于避免循环提权；提权后打开账号直接继承权限，不再弹 UAC。
function relaunchSelfAsAdmin() {
  const isElectronCli = path.basename(process.execPath).toLowerCase() === 'electron.exe';
  const args = isElectronCli ? [__dirname, '--buddy-elevated'] : ['--buddy-elevated'];
  const cwd = isElectronCli ? __dirname : path.dirname(process.execPath);
  let outer;
  if (isElectronCli) {
    // npm start 场景：需要清 ELECTRON_RUN_AS_NODE 并带上 app 路径，先提权 PowerShell
    const inner = [
      '$env:ELECTRON_RUN_AS_NODE=$null',
      '$env:HTTPS_PROXY=$null',
      '$env:https_proxy=$null',
      '$env:HTTP_PROXY=$null',
      '$env:http_proxy=$null',
      'Start-Process -FilePath ' + psQuote(process.execPath) +
        ' -WorkingDirectory ' + psQuote(cwd) +
        ' -ArgumentList @(' + args.map(psQuote).join(',') + ') -PassThru | Out-Null',
    ];
    const encoded = Buffer.from(inner.join('; '), 'utf16le').toString('base64');
    outer = 'Start-Process -FilePath ' + psQuote('powershell.exe') +
      ' -ArgumentList @(\'-NoProfile\',\'-NonInteractive\',\'-EncodedCommand\',' + psQuote(encoded) +
      ') -Verb RunAs -PassThru | Out-Null';
  } else {
    // 便携版 exe：直接对 exe 发起 runas，UAC 提示显示 BuddyDesktop.exe，与右键一致
    outer = 'Start-Process -FilePath ' + psQuote(process.execPath) +
      ' -WorkingDirectory ' + psQuote(cwd) +
      ' -ArgumentList @(' + args.map(psQuote).join(',') + ') -Verb RunAs -PassThru | Out-Null';
  }
  debugLog('self-elevate: ' + outer);
  try {
    cp.execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', outer], {
      encoding: 'utf8',
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    debugLog('self-elevate failed: ' + String((e.stderr || e.message || '')).trim());
  }
}

if (process.platform === 'win32' && !alreadyElevated && !isRunningAsAdmin()) {
  relaunchSelfAsAdmin();
  app.quit();
} else {
  app.whenReady().then(() => {
    createConsoleWindow();

    ipcMain.handle('get-data', () => loadData());
    ipcMain.handle('save-data', (_e, data) => { saveData(data); return true; });
    ipcMain.handle('get-client-path', () => {
      const d = loadData();
      return d.clientPath || findWorkBuddyExe();
    });
    ipcMain.handle('set-client-path', (_e, p) => {
      const d = loadData();
      d.clientPath = (p || '').trim();
      saveData(d);
      return d.clientPath || findWorkBuddyExe();
    });
    ipcMain.handle('launch-account', (_e, id, name) => launchAccount(id, name));
    ipcMain.handle('get-binding', (_e, id) => readBoundUid(id));

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createConsoleWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
