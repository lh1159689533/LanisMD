# LanisMD

## 专注书写，所见即所得

一款基于 Tauri 2 + React 构建的现代化跨平台 Markdown 编辑器，面向开发者与写作者，提供简洁优雅的所见即所得写作体验。

<p align="center">
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-blue" alt="Platform">
  <img src="https://img.shields.io/badge/Tauri-2.x-orange" alt="Tauri">
  <img src="https://img.shields.io/badge/React-18-61dafb" alt="React">
  <img src="https://img.shields.io/badge/TypeScript-5.6-3178c6" alt="TypeScript">
  <img src="https://img.shields.io/badge/license-MIT-green" alt="License">
</p>

## ✨ 功能特性

**编辑体验**

- **所见即所得编辑** — 基于 [Milkdown](https://milkdown.dev/)（ProseMirror）的富文本 Markdown 编辑体验，支持源码 / 预览模式切换
- **深色 / 浅色主题** — 内置多套主题，支持自定义配色与主题贡献
- **KaTeX 数学公式** — 支持行内与块级 LaTeX 数学公式渲染
- **Mermaid 图表** — 支持流程图、时序图、甘特图等 Mermaid 语法
- **画板 / 白板** — 基于 Plait 内置画板，支持思维导图、手绘图形
- **附件管理** — 拖拽或粘贴插入图片、PDF 等附件，支持文件块（File Block）

**工程能力**

- **AI 助手** — 内置 AI 对话面板，支持云端大模型与本地 LLM 补全（Ghost Completion）
- **MCP Server** — 内置 MCP 服务端，可作为 MCP 工具对外暴露文档能力，供外部 AI 客户端调用
- **Git 集成** — 在应用内查看文件变更、提交历史与差异对比
- **全局搜索** — 跨文件全文搜索与文件内搜索
- **文件树管理** — 侧边栏文件树浏览、拖拽排序，快速打开与管理文档
- **大纲导航** — 自动解析文档标题结构，滚动同步高亮，快速跳转
- **自动保存** — 编辑内容自动保存，防止数据丢失
- **文件监听** — 实时检测外部文件变更并同步更新
- **导出功能** — 支持将文档导出为多种格式
- **最近文件夹** — 快速访问最近打开的文件夹

**体验细节**

- **快捷键支持** — 常用操作绑定快捷键，提升效率
- **单实例 + 文件关联** — 通过系统默认应用打开 `.md` / `.markdown` / `.mdx` 文件
- **自动更新** — 内置更新器，推送版本更新
- **跨平台** — 支持 macOS（Apple Silicon / Intel）、Windows 与 Linux

## 技术栈

| 层级 | 技术 |
|------|------|
| 桌面框架 | [Tauri 2](https://v2.tauri.app/) |
| 前端框架 | [React 18](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/) |
| 构建工具 | [Vite 5](https://vitejs.dev/) |
| 编辑器内核 | [Milkdown](https://milkdown.dev/)（基于 ProseMirror）+ [CodeMirror 6](https://codemirror.net/) |
| 画板 | [Plait](https://github.com/worktile/plait) |
| 样式方案 | [Tailwind CSS 3](https://tailwindcss.com/) |
| 状态管理 | [Zustand](https://github.com/pmndrs/zustand) |
| 后端语言 | [Rust](https://www.rust-lang.org/) |
| MCP 框架 | [rmcp](https://github.com/modelcontextprotocol/rust-sdk) |

## 项目结构

```
LanisMD/
├── src/                          # 前端源码
│   ├── components/               # UI 组件
│   │   ├── ai-chat/              # AI 对话面板
│   │   ├── board/                # 画板 / 白板
│   │   ├── common/               # 通用组件（Toast 等）
│   │   ├── editor/               # 编辑器相关组件
│   │   ├── git/                  # Git 集成组件
│   │   ├── layout/               # 布局组件（标题栏、侧边栏、文件树等）
│   │   ├── preview/              # 预览组件
│   │   ├── quick-open/           # 快速打开
│   │   └── settings/             # 设置对话框
│   ├── editor/                   # 编辑器核心
│   │   ├── components/           # 编辑器 UI 组件
│   │   ├── hooks/                # 编辑器专用 Hooks
│   │   ├── plugins/              # Milkdown 插件
│   │   └── theme/                # 编辑器主题
│   ├── hooks/                    # 全局 React Hooks
│   ├── services/                 # 服务层（AI、文件块、浏览器、Tauri 桥接等）
│   ├── stores/                   # Zustand 状态管理
│   ├── styles/                   # 全局样式
│   ├── types/                    # TypeScript 类型定义
│   ├── utils/                    # 工具函数
│   ├── App.tsx                   # 应用入口组件
│   └── main.tsx                  # 渲染入口
├── src-tauri/                    # Tauri/Rust 后端源码
│   ├── src/
│   │   ├── commands/             # Tauri 命令（文件、AI、Git、MCP、搜索、系统等）
│   │   ├── mcp/                  # MCP Server 实现
│   │   ├── models/               # 数据模型
│   │   ├── services/             # 服务层（文件、配置、Git、AI、搜索等）
│   │   ├── lib.rs                # 应用装配入口
│   │   └── main.rs               # 进程入口
│   ├── capabilities/             # Tauri 能力声明
│   └── Cargo.toml                # Rust 依赖配置
├── public/                       # 静态资源
├── docs/                         # 项目文档（PRD、架构、设计等）
├── scripts/                      # 构建辅助脚本
├── .github/workflows/            # CI/CD（自动发布）
├── package.json                  # 前端依赖配置
├── vite.config.ts                # Vite 配置
├── tailwind.config.js            # Tailwind CSS 配置
└── tsconfig.json                 # TypeScript 配置
```

## 🚀 快速开始

### 环境要求

- [Node.js](https://nodejs.org/) >= 18
- [pnpm](https://pnpm.io/) >= 8
- [Rust](https://rustup.rs/) >= 1.70
- Tauri 2 系统依赖（参考 [Tauri 官方文档](https://v2.tauri.app/start/prerequisites/)）

### 安装依赖

```bash
# 克隆项目
git clone https://github.com/lh1159689533/LanisMD.git
cd LanisMD

# 安装前端依赖
pnpm install
```

### 开发模式

```bash
# 启动 Tauri 桌面开发模式（包含热重载）
pnpm tauri dev

# 或仅启动 Vite 前端开发服务
pnpm dev
```

### 构建发布

```bash
# 构建生产版本
pnpm tauri build
```

构建产物将输出到 `src-tauri/target/release/bundle/` 目录。

## ⌨️ 快捷键

| 快捷键 | 功能 |
|--------|------|
| `Cmd/Ctrl + N` | 新建文件 |
| `Cmd/Ctrl + O` | 打开文件 |
| `Cmd/Ctrl + S` | 保存文件 |
| `Cmd/Ctrl + B` | 切换侧边栏 |
| `Cmd/Ctrl + ,` | 打开设置 |
| `Cmd/Ctrl + Shift + L` | 切换大纲面板 |

## CI/CD

项目使用 GitHub Actions 进行自动化构建和发布：

- 推送 `v*` 标签或手动触发时自动构建
- 支持 macOS（ARM64 / x86_64）与 Windows 多平台构建
- 自动创建 GitHub Release 并生成自动更新所需的 `latest.json`
- 自定义 NSIS 安装器模板，支持中英文语言

## 许可证

[MIT License](LICENSE)
