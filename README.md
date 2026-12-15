# Buddy Desktop · 多账号 WorkBuddy 签到控制台

一个本地 Electron 桌面工具，用来管理多个 WorkBuddy 账号的每日签到：记录账号、集中打卡、保存连续签到天数，并一键打开/切换到对应账号的官方客户端窗口。

## 背景

WorkBuddy 桌面客户端本身只保存一份全局登录态，账号之间没有隔离，切换账号需要退出重登，且 UI 未提供账号切换入口。本项目的目标是：在不抓取凭证、不注入登录态、不自动化官方客户端的前提下，让多账号的日常签到更省事。

## 主要功能

- **账号管理**：添加账号名称、手机号、备注；添加后立即打开该账号的专属客户端，当场完成唯一一次登录。
- **签到看板**：按账号显示今日「待签 / 已签」，一键标记或撤销；自动统计总数、已签、待签、连续天数、累计次数。
- **账号切换**：点击账号卡片时，对应窗口已打开就聚焦过去，未打开才启动，不重复多开客户端。
- **登录身份核对**：只读取官方客户端自建的身份目录名（`user-<uid>-personal`）判断是否绑定正确；两个账号显示同一编号时会提示冲突，可解绑后重新登录。
- **主题与数据管理**：5 套主题、导出/导入 JSON 备份、清空数据。
- **路径配置**：自动探测 WorkBuddy 客户端路径，也支持手动指定。

## 多账号隔离原理

官方把登录态写在用户目录下固定的 `CodeBuddyExtension/auth` 中，并不按 `--user-data-dir` 隔离。因此本项目给每个账号分配：

- 独立实例编号（`WORKBUDDY_INSTANCE_NUMBER`）
- 独立数据目录（`WORKBUDDY_USER_DATA_DIR`）
- 独立配置目录（`WORKBUDDY_CONFIG_DIR`）
- **独立 `USERPROFILE` / `APPDATA` / `LOCALAPPDATA`**，让登录态文件真正按账号分开

每个账号首次在自己的窗口正常登录一次，之后登录态长期保持；换号不用退出重登，也不会互相顶掉。

## 合规边界

程序**不抓取 Cookie / Token、不注入登录态、不自动签到、不模拟点击、不读取官方页面内容**。签到动作全部由用户在官方客户端里手动完成，本工具只负责记账、提醒和窗口管理。与腾讯官方无关。

## 目录结构

```text
WorkDaddy/
├── buddy-desktop/          # Electron 桌面控制台源码
│   ├── main.js             # 主进程：账号隔离启动、窗口复用、数据读写
│   ├── preload.js          # contextBridge 白名单 API
│   └── renderer/           # 界面与交互
├── buddy-panel/            # 早期单文件 HTML 看板（轻量版）
└── BuddyDesktop-portable/  # 免安装 exe 运行目录
    └── BuddyDesktop.exe    # 双击启动
```

## 运行与构建

源码运行（需要 Node.js 与本地已安装的 Electron 依赖）：

```bat
...\WorkDaddy\buddy-desktop
npm start
```

日常使用直接双击：

```text
...\WorkDaddy\BuddyDesktop-portable\BuddyDesktop.exe
```

建议发送快捷方式到桌面。`BuddyDesktop-portable` 目录需整体保留，exe 依赖同目录下的 DLL 与 `resources`。

双击 `BuddyDesktop.exe` 时会弹一次 UAC，控制台以管理员权限启动（用 `--buddy-elevated` 避免循环提权）。之后点「打开此账号」会直接启动对应 WorkBuddy 并继承管理员权限，不再弹 UAC；已打开的窗口只做聚焦。

便携版目录里另附 `以管理员身份启动.vbs`，与直接双击 exe 效果相同，可作为桌面快捷方式的替代入口。

`npm start` 会自动先把源码同步到便携版，再启动源码版，所以每次改完代码执行一次即可同时更新两边。也可以只同步不启动：

```bat
c...\WorkDaddy\buddy-desktop
npm run sync
```

## 数据与存储

- 账号、签到记录、主题、客户端路径：`...\AppData\Roaming\buddy-desktop\buddy-accounts.json`
- 每个账号的官方客户端隔离目录：`...\AppData\Roaming\buddy-desktop\profiles\<账号ID>\`
- 登录凭证由官方客户端各自保管，本项目不读取其内容。

## 已知限制

- 每个账号仍需在专属窗口里正常登录一次；官方从不同时保存多个账号的登录态，这一步无法省略。
- 窗口聚焦目前按 Windows 进程实现，非 Windows 平台只保留启动逻辑。
- 登录身份核对基于官方目录命名规则，若官方改变存储结构需要同步调整。

![输入图片说明](image.png)
