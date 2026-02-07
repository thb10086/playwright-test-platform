# Playwright 测试自动化平台 v2.0

基于 Playwright 的 Web UI 测试自动化平台，支持录制、回放、环境变量、前置脚本、测试套件。

## 功能

- **脚本录制** — 基于 Playwright Codegen，浏览器中操作即可生成测试脚本
- **脚本管理** — 创建/编辑/删除，可视化步骤流 + 代码编辑双模式
- **脚本执行** — 静默（后台）/ 可视（浏览器窗口），支持步骤间隔、超时、重试
- **批量执行** — 一键执行项目下多个脚本
- **测试套件** — 将多个脚本编排为套件，按序执行
- **前置脚本** — 选择一个脚本（如登录）作为前置，其余脚本执行前自动先运行它
- **环境变量** — 项目级变量，脚本中使用 `{{VAR_NAME}}` 引用
- **实时反馈** — Socket.IO 推送执行进度和告警
- **多用户** — 注册/登录，数据隔离

## 技术栈

- **后端**: Node.js + Express + sql.js (SQLite)
- **前端**: React 18 + Vite + TailwindCSS + Lucide Icons
- **测试引擎**: Playwright
- **实时通信**: Socket.IO

## 快速开始

### 环境要求

- Node.js >= 18.x

### Windows 一键安装

1. 双击 `install.bat` — 安装依赖 + 构建前端 + 安装 Chromium
2. 双击 `start.bat` — 启动服务
3. 浏览器访问 `http://localhost:3001`

### 命令行安装

```bash
# 安装全部依赖（服务端 + 客户端 + Playwright 浏览器）
npm run install-all

# 构建前端
npm run build

# 启动生产服务（端口 3001）
npm start
```

### 开发模式

```bash
# 前后端同时启动（热更新）
npm run dev

# 前端开发服务器: http://localhost:5173（代理 API 到 3001）
# 后端服务器:     http://localhost:3001
```

## 打包发布

双击 `pack.bat` 即可自动构建并生成 `playwright-test-platform-release.zip`。

或手动打包：

```bash
npm run build
# 将 server/、client/dist/、package.json、install.bat、start.bat 打包即可
```

## 项目结构

```
playwright-test-platform/
├── server/                    # 后端
│   ├── index.js               # Express 入口，路由注册，Socket.IO
│   ├── database.js            # sql.js 数据库封装，表结构，迁移
│   └── routes/
│       ├── auth.js            # 认证（注册/登录/Token）
│       ├── projects.js        # 项目 CRUD
│       ├── scripts.js         # 脚本 CRUD + 重录
│       ├── executions.js      # 执行/批量执行/统计/告警
│       ├── recorder.js        # Playwright Codegen 录制
│       ├── settings.js        # 项目设置（环境变量/前置脚本）
│       └── suites.js          # 测试套件 CRUD + 执行
├── client/                    # 前端 (React + Vite)
│   ├── src/
│   │   ├── App.jsx            # 路由配置
│   │   ├── main.jsx           # 入口
│   │   ├── index.css          # 全局样式
│   │   ├── context/           # AuthContext
│   │   ├── components/        # Layout, StepFlowEditor
│   │   ├── pages/             # 所有页面组件
│   │   └── utils/api.js       # 统一 API 请求层
│   └── dist/                  # 构建产物（生产环境由 Express 托管）
├── data/                      # SQLite 数据库（运行时自动生成）
├── package.json
├── install.bat                # Windows 一键安装
├── start.bat                  # Windows 一键启动
├── pack.bat                   # Windows 一键打包
└── README.md
```

## 使用指南

1. **注册账号** — 首次访问自动跳转注册页
2. **创建项目** — 设置项目名称和目标网站 URL
3. **录制脚本** — 在项目详情点击「录制脚本」，浏览器中操作即自动生成
4. **配置环境变量** — 在项目设置 tab 添加变量（如 USERNAME、PASSWORD）
5. **设置前置脚本** — 选择登录脚本作为前置脚本
6. **创建套件** — 在测试套件 tab 组装多个脚本，设置执行顺序
7. **执行** — 单脚本/批量/套件三种方式，支持静默和可视模式
8. **查看结果** — 执行记录页查看步骤详情、截图、告警

## 配置项

| 项目 | 默认值 | 说明 |
|------|--------|------|
| PORT | 3001 | 服务端口，可通过环境变量覆盖 |
| 数据库 | data/ | SQLite 文件，自动创建和迁移 |
| 步骤间隔 | 500ms | 脚本步骤之间的等待时间 |
| 超时 | 30000ms | 单步骤最大等待时间 |
| 重试 | 0 | 步骤失败重试次数 |

## License

MIT
