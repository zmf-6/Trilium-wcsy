# Trilium Notes 构建与运行完整指南

## 📋 目录
- [1. 项目架构概述](#1-项目架构概述)
- [2. 后端技术栈详解](#2-后端技术栈详解)
- [3. 环境要求](#3-环境要求)
- [4. 安装依赖流程](#4-安装依赖流程)
- [5. 构建前后端包](#5-构建前后端包)
- [6. 运行生产环境](#6-运行生产环境)
- [7. 运行本地开发环境](#7-运行本地开发环境)
- [8. 常见问题排查](#8-常见问题排查)

---

## 1. 项目架构概述

### 1.1 项目类型
**TriliumNext/Trilium** 是一个 **Monorepo（单体仓库）** 项目，使用 **pnpm workspace** 进行多包管理。

### 1.2 核心架构模式
```
┌─────────────────────────────────────────────────────────────┐
│                    Trilium Notes 架构                        │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐   │
│  │   前端 Client │    │  后端 Server │    │ 桌面 Desktop │   │
│  │  (Web UI)    │◄──►│ (Node.js)    │◄──►│  (Electron)  │   │
│  └──────────────┘    └──────────────┘    └──────────────┘   │
│         ▲                   ▲                   ▲           │
│         │                   │                   │           │
│  ┌──────┴───────────────────┴───────────────────┴───────┐   │
│  │                  共享核心层 (packages)                 │   │
│  └───────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌───────────────────────────────────────────────────────┐   │
│  │              基础设施 & 工具链                         │   │
│  │  • TypeScript  • Vite/Rollup  • pnpm  • Vitest       │   │
│  └───────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

### 1.3 主要模块说明

#### **apps/** - 应用程序目录
| 应用 | 路径 | 说明 |
|------|------|------|
| **Client（前端）** | `apps/client` | 基于 Preact/React 的 Web UI，使用 Vite 构建 |
| **Server（后端）** | `apps/server` | Express.js + TypeScript 后端服务，提供 API 和静态文件服务 |
| **Desktop（桌面）** | `apps/desktop` | Electron 桌面应用，封装了前端和后端 |
| **Mobile（移动端）** | `apps/mobile` | 移动端适配界面 |
| **Web Clipper** | `apps/web-clipper` | 浏览器扩展，用于网页剪藏 |
| **Standalone** | `apps/standalone` | 独立版本（包含嵌入式数据库） |

#### **packages/** - 共享包目录
| 包名 | 说明 |
|------|------|
| `trilium-core` | 核心业务逻辑（数据库操作、实体管理等） |
| `commons` | 工具函数和公共代码 |
| `ckeditor5` / `ckeditor5-*` | 定制的富文本编辑器 |
| `codemirror` | 代码编辑器组件 |
| `share-theme` | 共享主题样式 |
| `pdfjs-viewer` | PDF 查看器 |
| 其他工具包 | highlightjs, splitjs, express-partial-content 等 |

---

## 2. 后端技术栈详解

### 2.1 核心技术

#### **运行时环境**
- **Node.js**: v22.20.0+ （LTS 版本）
- **TypeScript**: v6.0.3 （主要开发语言）
- **包管理器**: pnpm v11.6.0+

#### **Web 框架**
```javascript
// 主框架: Express.js v5.2.1
"express": "5.2.1"

// 关键中间件:
"express-session": "1.19.0"      // 会话管理
"cookie-parser": "1.4.7"         // Cookie 解析
"helmet": "8.2.0"                // 安全头设置
"compression": "1.8.1"           // 响应压缩
"csrf-csrf": "4.0.3"             // CSRF 保护
"multer": "2.1.1"                // 文件上传
```

#### **数据库**
```javascript
// SQLite 数据库引擎
"better-sqlite3": "12.10.0"

// 特点:
// ✅ 同步 API，性能优秀
// ✅ 内嵌式，无需额外安装数据库服务器
// ✅ 支持事务、索引、触发器等完整 SQL 功能
// ⚠️ 需要原生编译（C++ Addon）
```

#### **模板引擎**
```javascript
"ejs": "6.0.1"  // 用于渲染 HTML 页面（登录页、错误页等）
```

#### **AI 功能集成**
```javascript
"@ai-sdk/anthropic": "3.0.83"     // Claude AI 集成
"@ai-sdk/google": "3.0.81"        // Google Gemini 集成
"@ai-sdk/openai": "3.0.70"        // OpenAI GPT 集成
"ai": "6.0.202"                   // AI SDK 核心
"@modelcontextprotocol/sdk": "^1.12.1"  // MCP 协议支持
```

#### **其他重要依赖**
```javascript
// 文件处理
"archiver": "8.0.0"               // ZIP 压缩
"yauzl": "3.4.0"                  // ZIP 解压
"jimp": "1.6.1"                   // 图片处理
"tesseract.js": "7.0.0"           // OCR 文字识别

// 数据处理
"marked": "18.0.5"                // Markdown 转 HTML
"html-to-text": "10.0.0"         // HTML 提取文本
"cheerio": "1.2.0"                // HTML DOM 操作
"officeparser": "7.2.0"           // Office 文档解析

// 国际化
"i18next": "26.3.1"
"i18next-fs-backend": "2.6.6"

// WebSocket
"ws": (通过 @types/ws)             // 实时通信
```

### 2.2 后端架构特点

#### **分层架构**
```
┌─────────────────────────────────────────┐
│            Controller Layer             │  ← 路由处理、请求验证
├─────────────────────────────────────────┤
│            Service Layer                │  ← 业务逻辑
├─────────────────────────────────────────┤
│            Repository Layer             │  ← 数据库操作
├─────────────────────────────────────────┤
│            Core Layer (trilium-core)    │  ← 核心实体、属性、分支
└─────────────────────────────────────────┘
```

#### **关键设计模式**
- **依赖注入**: 使用 cls-hooked 实现请求上下文
- **事件驱动**: 基于事件的实体变更通知系统
- **插件化**: 支持前端脚本和后端脚本扩展
- **多租户**: 通过 session 和 token 实现用户隔离

---

## 3. 环境要求

### 3.1 必需软件

| 软件 | 最低版本 | 推荐版本 | 用途 |
|------|---------|---------|------|
| **Node.js** | >= 18.x | >= 22.20.0 LTS | JavaScript 运行时 |
| **pnpm** | >= 8.x | >= 11.6.0 | 包管理器 |
| **Git** | 最新版 | 最新版 | 版本控制 |

### 3.2 开发工具（必需）

#### **Windows 系统 - Visual Studio Build Tools**

由于 `better-sqlite3` 是 C++ 原生模块，**必须安装 C++ 编译工具**：

##### 方案 A：安装 VS Build Tools（推荐）⭐⭐⭐

1. **下载**：
   - 访问 https://visualstudio.microsoft.com/visual-cpp-build-tools/
   - 下载 **Build Tools for Visual Studio 2022**

2. **安装**：
   ```bash
   # 运行安装程序
   vs_BuildTools.exe
   ```
   
3. **选择工作负载**：
   - ✅ **勾选 "Desktop development with C++"** (使用 C++ 的桌面开发)
   - 可选组件：
     - MSVC v143 - VS 2022 C++ x64/x86 生成工具
     - Windows 11 SDK
   - 点击 **Install**

4. **验证安装**：
   ```bash
   # 打开 "x64 Native Tools Command Prompt for VS 2022"
   cl  # 应该显示编译器版本
   ```

##### 方案 B：使用完整 Visual Studio 2022

如果你已经安装了完整版 VS2022：

1. 打开 **Visual Studio Installer**
2. 点击 **修改**
3. 在 **单个组件** 中确保已勾选：
   - ✅ **MSVC v143 - VS 2022 C++ x64/x64 生成工具**
   - ✅ **Windows 11 SDK**
4. 点击 **修改**

##### 方案 C：自动安装工具（最简单）🚀

```bash
# 以管理员身份运行 PowerShell
npm install -g windows-build-tools --vs2022
```

**注意**：
- 需要管理员权限
- 会自动安装 Python 和 C++ 编译工具
- 耗时约 10-30 分钟

### 3.3 Python 要求

**better-sqlite3** 编译需要 Python：

- **版本**: Python 3.x（推荐 3.11+）
- **配置**: node-gyp 会自动检测系统 Python

验证：
```bash
python --version
# 应该显示: Python 3.x.x
```

### 3.4 可选软件

| 软件 | 用途 | 是否必须 |
|------|------|---------|
| Docker | 容器化部署 | ❌ 可选 |
| VPN/代理 | 加速 npm 下载 | ⚠️ 国内推荐 |

---

## 4. 安装依赖流程

### 4.1 克隆仓库

```bash
# 使用 Git 克隆项目
git clone https://github.com/TriliumNext/Trilium.git
cd Trilium
```

### 4.2 检查 Node.js 环境

```bash
# 检查 Node.js 版本（需要 >= 18）
node --version
# 输出示例: v22.20.0

# 检查 pnpm 版本（需要 >= 8）
pnpm --version
# 输出示例: 11.6.0
```

**如果未安装 pnpm**：
```bash
# 安装 pnpm
npm install -g pnpm
```

### 4.3 配置 npm 镜像源（可选但推荐）

#### 国内用户建议切换到官方源或稳定镜像：

```bash
# 方案 1: 使用官方 npm 源（配合代理）
pnpm config set registry https://registry.npmjs.org/

# 方案 2: 使用淘宝镜像（如果网络不稳定）
pnpm config set registry https://registry.npmmirror.com/

# 方案 3: 使用腾讯云镜像
pnpm config set registry https://mirrors.cloud.tencent.com/npm/
```

**当前镜像检查**：
```bash
pnpm config get registry
```

### 4.4 执行安装命令

#### 基础安装命令
```bash
# 在项目根目录执行
pnpm i
# 或完整写法
pnpm install
```

#### 安装过程详解

**第一阶段：依赖解析**
```
Scope: all 31 workspace projects        ← 处理 31 个工作区项目
✓ Lockfile passes supply-chain policies  ← 锁文件安全检查通过
Lockfile is up to date, resolution step is skipped  ← 锁文件最新，跳过解析
Packages: +2998                          ← 将要安装 2998 个包
++++++++++++++++++++++++++++++++++++++++++++++++++  ← 进度条
```

**第二阶段：下载包**
```
Downloading @excalidraw/excalidraw@0.18.1: 31.23 MB/31.23 MB, done  ← 下载大包
Progress: resolved 0, reused 2709, downloaded 1, added 2998, done    ← 安装完成
```

**第三阶段：执行 postinstall 脚本**
```
node_modules/better-sqlite3: Running install script, done in 1m 8s  ← 编译原生模块
node_modules/esbuild: Running postinstall script, done in 937ms       ← esbuild 编译
node_modules/electron-winstaller: Running install script, done in 230ms
...
```

**第四阶段：Electron 原生模块重建**
```
postinstall$ tsx scripts/electron-rebuild.mts && pnpm prepare
│ Using Electron version from package.json
│ Rebuilding apps/desktop with 41.7.2 for x64...  ← 为 Electron 重建原生模块
│ Rebuilding apps/edit-docs with 41.7.2 for x64...
└─ Running...                                      ← 正在重建
```

### 4.5 安装时间预估

| 阶段 | 首次安装 | 缓存命中 |
|------|---------|---------|
| 依赖下载 | 5-15 分钟 | < 1 分钟 |
| better-sqlite3 编译 | 1-2 分钟 | 跳过 |
| Electron 重建 | 3-5 分钟 | 1-3 分钟 |
| **总计** | **10-25 分钟** | **2-5 分钟** |

### 4.6 常见问题及解决

#### 问题 1：网络超时错误
```
[WARN] GET `https://registry.npmmirror.com/xxx.tgz` error (23). Will retry...
TimeoutError: The operation was aborted due to timeout
```

**解决方案**：
```bash
# 切换到更稳定的镜像源
pnpm config set registry https://registry.npmjs.org/

# 或启用代理（如果有）
set HTTP_PROXY=http://127.0.0.1:7890
set HTTPS_PROXY=http://127.0.0.1:7890

# 重新安装
pnpm i
```

#### 问题 2：better-sqlite3 编译失败
```
gyp ERR! find VS - "Visual Studio C++ core features" missing
gyp ERR! find VS could not find a version of Visual Studio 2017 or newer to use
```

**解决方案**：
1. **确认已安装 C++ 工具**（参考 3.2 节）
2. **使用正确的终端**：
   - 打开 **"x64 Native Tools Command Prompt for VS 2022"**
   - 或在 VSCode 中初始化 VS 环境
3. **重新编译**：
   ```bash
   pnpm rebuild better-sqlite3
   ```

#### 问题 3：Python 未找到
```
gyp ERR! find Python Python is not set from command line or npm configuration
```

**解决方案**：
```bash
# 设置 Python 路径
npm config set python C:\Users\你的用户名\AppData\Local\Programs\Python\Python313\python.exe

# 重新安装
pnpm i
```

#### 问题 4：权限不足
```
EPERM: operation not permitted, mkdir '...node_modules'
```

**解决方案**：
```bash
# 以管理员身份运行 PowerShell
# 或关闭占用文件的程序（VSCode、杀毒软件等）
```

### 4.7 验证安装成功

安装完成后，应该看到：
```bash
# 检查 node_modules 是否存在
Test-Path node_modules
# 输出: True

# 检查关键包是否安装
ls node_modules | Select-String "better-sqlite3"
ls node_modules | Select-String "express"
```

---

## 5. 构建前后端包

### 5.1 构建命令总览

| 命令 | 说明 | 产物位置 | 耗时 |
|------|------|---------|------|
| `pnpm client:build` | 构建前端（客户端） | `apps/client/dist/` | 12-40 秒 |
| `pnpm server:build` | 构建后端（服务器） | `apps/server/dist/` | 10-60 秒 |
| `pnpm desktop:build` | 构建桌面应用 | `apps/desktop/dist/` | 2-5 分钟 |

### 5.2 构建前端包

#### 命令
```bash
pnpm client:build
```

#### 实际执行的命令（来自 apps/client/package.json）
```json
{
  "scripts": {
    "build": "cross-env NODE_OPTIONS=--max-old-space-size=4096 vite build"
  }
}
```

#### 构建过程详解

**步骤 1：Vite 打包**
```
vite v8.0.16 building for production...
✓ 1234 modules transformed.
```

**步骤 2：生成资源清单**
```
dist/src/render_to_xlsx-CDvcEQaD.js                    933.67 kB │ gzip:   258.06 kB
dist/src/leaflet-maplibre-gl-BNUo5W0J.js             1,033.33 kB │ gzip:   274.56 kB
dist/src/jquery_types-BAKL8Vzv.js                    1,122.88 kB │ gzip:   118.38 kB
dist/src/typescript-DwSMLRnc.js                      3,470.50 kB │ gzip:   975.29 kB
dist/src/Spreadsheet-rQlTHF4c.js                     5,843.82 kB │ gzip: 1,599.74 kB
...
```

**步骤 3：警告信息（可忽略）**
```
[EVAL] Use of direct `eval` function...          ← 设计使然，用于动态脚本执行
(!) Some chunks are larger than 500 kB...        ← 功能丰富导致，正常现象
[INEFFECTIVE_DYNAMIC_IMPORT]...                    ← 优化提示，不影响功能
```

**步骤 4：构建完成**
```
✓ built in 38.43s                                  ← 成功！耗时 38.43 秒
```

#### 前端构建产物结构
```
apps/client/dist/
├── index.html                    # 入口 HTML
├── assets/
│   ├── icon-classic.svg
│   ├── icon.png
│   └── manifest.webmanifest
└── src/
    ├── *.js                     # 所有 JavaScript chunks
    └── *.css                    # 样式文件
```

#### 重要警告说明

| 警告类型 | 严重程度 | 说明 | 是否需要处理 |
|---------|---------|------|------------|
| EVAL 警告 | ⚠️ 低风险 | 使用 eval() 执行用户脚本 | ❌ 无需处理（设计如此） |
| 大文件警告 | ℹ️ 信息性 | 单个 chunk > 500KB | ❌ 无需处理（功能必需） |
| 动态导入优化 | 💡 提示 | 可优化加载策略 | ❌ 可选优化 |
| 插件耗时统计 | 📊 信息 | 显示各插件耗时占比 | ❌ 无需处理 |

### 5.3 构建后端包

#### 命令
```bash
pnpm server:build
```

#### 实际执行的命令（来自 apps/server/package.json）
```json
{
  "scripts": {
    "build": "tsx scripts/build.ts",
    "start-prod-no-dir": "pnpm build && cross-env TRILIUM_ENV=production TRILIUM_PORT=8082 node dist/main.cjs"
  }
}
```

#### 构建过程详解

**步骤 1：TypeScript 编译**
```bash
$ tsx scripts/build.ts
```

这个脚本会：
1. 编译所有 TypeScript 源码为 CommonJS 格式
2. 复制静态资源到 dist 目录
3. 生成版本化的 URL 配置
4. 处理国际化文件

**步骤 2：输出版本信息**
```
Versioned URLs: 0.103.0.
```

**步骤 3：构建完成**
```
# 无显式成功消息，回到命令行提示符即表示成功
C:\Users\wangh\Desktop\zmf\code\TriliumNotes\Trilium>
```

#### 后端构建产物结构
```
apps/server/dist/
├── main.cjs                      # 主入口文件（编译后的 Node.js 程序）
├── src/                          # 编译后的源码
│   ├── services/
│   ├── routes/
│   └── ...
├── db/                           # 数据库迁移文件（可选）
├── public/                       # 静态资源（包含前端构建产物）
│   └── ...
└── [其他运行时资源]
```

### 5.4 构建顺序注意事项

**重要**：必须先构建前端，再构建后端！

原因：
- 后端构建时会将前端的 `dist/` 目录复制到 `apps/server/dist/public/`
- 如果前端未构建，后端将无法找到前端资源

**正确顺序**：
```bash
# 1️⃣ 先构建前端
pnpm client:build

# 2️⃣ 再构建后端
pnpm server:build
```

或者使用一键构建（推荐）：
```bash
# 这个命令会按正确顺序构建前后端
pnpm server:start-prod-no-dir
```

### 5.5 增量构建

如果只修改了前端代码：
```bash
# 只重新构建前端即可
pnpm client:build
```

如果只修改了后端代码：
```bash
# 只重新构建后端
pnpm server:build
```

如果修改了共享包（packages/*）：
```bash
# 需要同时重新构建前后端
pnpm client:build && pnpm server:build
```

---

## 6. 运行生产环境

### 6.1 启动生产环境

#### 方法一：使用 npm script（推荐）⭐⭐⭐

```bash
pnpm server:start-prod
```

这个命令会依次执行：
1. 构建前端（如未构建）
2. 构建后端（如未构建）
3. 启动生产服务器

#### 方法二：分步启动

```bash
# 步骤 1: 构建前端
pnpm client:build

# 步骤 2: 构建后端
pnpm server:build

# 步骤 3: 启动服务器
pnpm start-prod-no-dir
```

#### 方法三：直接运行 Node.js

```bash
cd apps/server

# 设置环境变量并启动
set TRILIUM_ENV=production
set TRILIUM_PORT=8082
set TRILIUM_DATA_DIR=data
node dist/main.cjs
```

### 6.2 启动过程输出解读

#### 成功启动的标志
```
 _____     _ _ _
|_   _| __ (_) (_)_   _ _ __ ___   | \ | | ___ | |_ ___  ___
  | || '__| | | | | | '_ ` _ \  |  \| |/ _ \| __/ _ \/ __|
  | || |  | | | | |_| | | | | | | | |\  | (_) | ||  __/\__ \
  |_||_|  |_|_|_\__,_|_| |_| |_| |_| \_|\___/ \__\___||___/ 0.103.0

📦 Versions:    app=0.103.0 db=238 sync=39 clipper=1.0
🔧 Build:       2025-06-07 09:45:40 (7cbff47078)
📂 Data dir:    C:\Users\wangh\Desktop\zmf\code\TriliumNotes\Trilium\apps\server\data
⏰ UTC time:    2026-06-16 08:34:33
💻 CPU:         Intel(R) Core(TM) i7-10870H CPU @ 2.20GHz (16-core @ 2208 Mhz)
💾 DB size:     4 KiB

Backend script execution is DISABLED.
MCP server registered at /mcp (localhost only)
Trusted reverse proxy: false

App HTTP server starting up at port 8082

╔════════════════════════════════════════════════════════════╗
║  DB not initialized, please visit setup page -              ║
║  http://localhost:8082 to initialize Trilium.               ║
╚════════════════════════════════════════════════════════════╝

Listening on port 8082
```

#### 关键信息说明

| 字段 | 含义 | 示例值 |
|------|------|--------|
| **Versions** | 各组件版本号 | app=0.103.0, db=238, sync=39 |
| **Build** | 构建时间和 Git Hash | 2025-06-07 09:45:40 (7cbff47078) |
| **Data dir** | 数据存储路径 | `...\apps\server\data` |
| **DB size** | 数据库大小 | 4 KiB（新数据库） |
| **Backend script execution** | 后端脚本执行状态 | DISABLED（默认禁用） |
| **MCP server** | MCP 协议接口 | 注册在 /mcp 路径（仅本地访问） |
| **Listening on port** | 监听端口 | 8082 |

### 6.3 访问应用

#### 首次初始化

1. **打开浏览器访问**：
   ```
   http://localhost:8082
   ```

2. **看到初始化页面**：
   - 创建管理员账户（用户名/密码）
   - 选择笔记类型（个人/团队）
   - 配置同步选项（可跳过）

3. **进入主界面**：
   - 开始使用 Trilium Notes！

#### 后续访问

直接访问：http://localhost:8082

登录之前创建的管理员账户。

### 6.4 生产环境配置

#### 环境变量说明

| 变量名 | 默认值 | 说明 |
|--------|-------|------|
| `TRILIUM_ENV` | development | 运行环境：`development` 或 `production` |
| `TRILIUM_PORT` | 8080 | 监听端口 |
| `TRILIUM_DATA_DIR` | data | 数据目录路径 |
| `TRILIUM_RESOURCE_DIR` | src | 资源目录路径（开发用） |
| `TRILIUM_INTEGRATION_TEST` | - | 集成测试模式 |

#### 配置文件

生产环境的配置文件位于数据目录：
```
apps/server/data/config.ini
```

主要配置项：
```ini
[General]
; 应用程序设置
instanceName = My Trilium Instance
; 安全设置
backendScriptingEnabled = true  ; 启用后端脚本（谨慎开启）

[Network]
; 网络设置
port = 8082

[Security]
; 安全配置
; ...
```

### 6.5 停止服务器

在运行服务器的终端中按：
```
Ctrl + C
```

服务器会优雅地关闭，保存所有数据。

### 6.6 生产环境最佳实践

#### ✅ 推荐
- 使用反向代理（Nginx/Apache）处理 HTTPS
- 配置防火墙规则限制端口访问
- 定期备份数据目录
- 使用进程管理器（PM2）保持服务运行

#### ❌ 不推荐
- 直接暴露 8082 端口到公网
- 以 root/administrator 身份运行
- 在生产环境启用 `backendScriptingEnabled`

---

## 7. 运行本地开发环境

### 7.1 启动开发服务器

#### 后端开发服务器（热重载）

```bash
pnpm server:start
```

实际执行：
```bash
cross-env NODE_ENV=development TRILIUM_ENV=dev TRILIUM_DATA_DIR=data TRILIUM_RESOURCE_DIR=src tsx watch ./src/main.ts
```

**特点**：
- ✅ 使用 `tsx watch` 实现热重载
- ✅ 修改代码后自动重启
- ✅ 从 `src/` 目录直接运行（无需构建）
- ✅ 数据存储在 `data/` 目录

**输出示例**：
```
[tsx] watching for file changes...
Server starting on port 8080...
Environment: development
Mode: dev
Ready to accept connections
```

#### 前端开发服务器（HMR - 热模块替换）

**方式一：独立运行前端开发服务器**
```bash
cd apps/client
pnpm dev
# 或
vite dev
```

**方式二：通过后端代理访问（推荐）**

当后端开发服务器运行时，它会自动为前端提供开发服务。

访问：http://localhost:8080

前端会以开发模式运行，支持 HMR。

### 7.2 开发环境 vs 生产环境对比

| 特性 | 开发环境 (`dev`) | 生产环境 (`production`) |
|------|------------------|----------------------|
| **启动命令** | `pnpm server:start` | `pnpm server:start-prod` |
| **源码** | 直接从 `src/` 运行 | 从 `dist/` 运行 |
| **热重载** | ✅ 支持 | ❌ 不支持 |
| **Source Map** | ✅ 详细 | ❌ 压缩/无 |
| **错误提示** | ✅ 友好详细 | ❌ 最小化 |
| **性能** | 较慢（未优化） | 最快（压缩优化） |
| **调试** | ✅ 容易 | ⚠️ 困难 |
| **默认端口** | 8080 | 8082 |
| **日志级别** | verbose/debug | warn/error |

### 7.3 多实例开发

如果需要同时运行多个实例（避免端口冲突）：

```bash
# 实例 1（默认）
pnpm server:start
# 端口: 8080, 数据目录: data

# 实例 2（替代方案）
pnpm server:start-alt
# 端口: 8081, 数据目录: data2
```

### 7.4 开发调试技巧

#### VSCode 调试配置

创建 `.vscode/launch.json`：

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "type": "node",
      "request": "launch",
      "name": "Launch Server (Dev)",
      "program": "${workspaceFolder}/apps/server/src/main.ts",
      "cwd": "${workspaceFolder}/apps/server",
      "runtimeArgs": ["--loader", "tsx"],
      "env": {
        "NODE_ENV": "development",
        "TRILIUM_ENV": "dev",
        "TRILIUM_DATA_DIR": "data",
        "TRILIUM_RESOURCE_DIR": "src"
      },
      "console": "integratedTerminal",
      "restart": true
    }
  ]
}
```

#### 日志查看

开发环境默认输出详细日志。如需调整：

```bash
# 设置日志级别
set LOG_LEVEL=debug  # trace, debug, info, warn, error
```

### 7.5 开发工作流示例

#### 典型的开发流程

```bash
# 终端 1: 启动后端开发服务器
pnpm server:start

# 终端 2: 运行测试（可选）
pnpm server:test

# 终端 3: 运行前端 lint（可选）
pnpm client:stylelint
```

#### 修改代码后的流程

1. **修改后端代码**（`apps/server/src/*.ts`）
   - 保存文件
   - 自动重启服务器（tsx watch）
   - 刷新浏览器查看效果

2. **修改前端代码**（`apps/client/src/*.ts`, `*.tsx`）
   - 保存文件
   - 前端 HMR 自动更新
   - 页面无刷新更新

3. **修改共享包**（`packages/trilium-core/src/*.ts`）
   - 保存文件
   - 可能需要手动重启后端服务器
   - 前端可能需要刷新

---

## 8. 常见问题排查

### 8.1 构建问题

#### 问题：内存不足
```
JavaScript heap out of memory
```

**解决方案**：
```bash
# 增加 Node.js 内存限制
set NODE_OPTIONS=--max-old-space-size=8192
pnpm client:build
```

#### 问题：端口被占用
```
Error: listen EADDRINUSE :::8080
```

**解决方案**：
```bash
# 查找占用端口的进程
netstat -ano | findstr :8080

# 结束进程（PID 替换为实际的进程 ID）
taskkill /PID <PID> /F

# 或使用其他端口
set TRILIUM_PORT=8088
pnpm server:start
```

#### 问题：TypeScript 编译错误
```
error TS2307: Cannot find module 'xxx'
```

**解决方案**：
```bash
# 清除缓存并重新安装
Remove-Item -Recurse -Force node_modules
Remove-Item pnpm-lock.yaml
pnpm i

# 重新构建
pnpm client:build
pnpm server:build
```

### 8.2 运行时问题

#### 问题：数据库锁定
```
Database is locked
```

**原因**：另一个实例正在使用该数据库

**解决方案**：
```bash
# 确保只有一个实例在运行
# 检查是否有残留的 node 进程
tasklist | findstr node

# 结束所有 node 进程
taskkill /IM node.exe /F

# 重新启动
pnpm server:start-prod
```

#### 问题：前端资源 404
```
GET /app.js 404 Not Found
```

**原因**：前端未构建或构建产物未复制到后端

**解决方案**：
```bash
# 重新按顺序构建
pnpm client:build
pnpm server:build

# 重启服务器
pnpm server:start-prod
```

#### 问题：MCP 服务不可用
```
MCP endpoint returns 404
```

**说明**：MCP 仅限 localhost 访问，这是正常的安全限制。

### 8.3 性能优化建议

#### 开发环境加速
```bash
# 使用 SWC 替代 Babel（更快）
# 已集成在项目中（.swcrc 配置文件）

# 排除不需要的文件
# vite.config.ts 中 optimizeDeps.exclude
```

#### 生产环境优化
```bash
# 启用 Gzip/Brotli 压缩（Nginx 层面）
# 使用 CDN 分发静态资源
# 开启 HTTP/2
# 配置适当的缓存策略
```

---

## 📚 附录

### A. 快速命令参考卡

```bash
# ===== 环境准备 =====
pnpm i                              # 安装依赖

# ===== 构建 =====
pnpm client:build                   # 构建前端
pnpm server:build                   # 构建后端
pnpm desktop:build                  # 构建桌面应用

# ===== 开发环境 =====
pnpm server:start                   # 启动后端开发服务器
pnpm desktop:start                  # 启动桌面应用开发模式

# ===== 生产环境 =====
pnpm server:start-prod              # 构建并启动生产服务器
pnpm desktop:start-prod             # 启动桌面应用生产模式

# ===== 测试 =====
pnpm server:test                    # 运行后端测试
pnpm client:test                    # 运行前端测试
pnpm test:all                       # 运行所有测试

# ===== 工具 =====
pnpm rebuild better-sqlite3         # 重建 SQLite 模块
pnpm typecheck                      # 类型检查
```

### B. 目录结构速查

```
Trilium/
├── apps/
│   ├── client/                     # 前端应用
│   │   ├── src/                    # 源码
│   │   ├── dist/                   # 构建产物
│   │   └── package.json
│   │
│   ├── server/                     # 后端应用
│   │   ├── src/                    # 源码
│   │   ├── dist/                   # 构建产物
│   │   ├── data/                   # 数据目录（运行时生成）
│   │   └── package.json
│   │
│   ├── desktop/                    # 桌面应用
│   ├── mobile/                     # 移动端
│   └── web-clipper/                # 浏览器剪藏扩展
│
├── packages/                       # 共享包
│   ├── trilium-core/               # 核心业务逻辑
│   ├── commons/                    # 公共工具
│   ├── ckeditor5/                  # 富文本编辑器
│   └── ...                         # 其他包
│
├── docs/                           # 文档
├── package.json                    # 根 package.json（workspace 配置）
├── pnpm-lock.yaml                  # 锁文件
└── node_modules/                   # 依赖（安装后生成）
```

### C. 有用的链接

- **官方文档**: https://docs.triliumnotes.org
- **GitHub 仓库**: https://github.com/TriliumNext/Trilium
- **问题反馈**: https://github.com/TriliumNext/Trilium/issues
- **社区讨论**: 
  - Matrix: https://matrix.to/#/#triliumnext:matrix.org
  - GitHub Discussions: https://github.com/TriliumNext/Trilium/discussions

---

## 📝 文档版本信息

- **文档版本**: 1.0
- **适用 Trilium 版本**: 0.103.0+
- **最后更新**: 2026-06-16
- **作者**: AI Assistant (基于实际构建经验整理)

---

**祝你在 Trilium Notes 的开发和使用过程中一切顺利！** 🎉