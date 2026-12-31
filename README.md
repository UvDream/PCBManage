# PCB 焊装管家

PCB 焊装管家是一款面向 PCB 手工焊接与元器件管理的桌面应用，提供 3D 电路板查看、焊接进度跟踪、库存管理、BOM 核对和 STC 芯片烧录辅助功能。

## 主要功能

- **3D 焊接演示**：查看 PCB 正反面和元器件位置，切换电路板方案；点击器件可查看立创商城图片、型号及参数。
- **焊接进度管理**：按板卡记录焊接状态，支持新建板卡、完工归档、返修解锁和同型号器件批量标记。
- **库存联动**：焊接时自动扣减匹配器件库存，取消焊接时退回库存；可查看缺料和低库存提示及出入库流水。
- **库存管理**：导入立创商城订单表格，维护器件信息、图片、参数、库存数量和料盒位置，也可手动新增或调整库存。
- **新板 BOM 核对**：导入立创商城或嘉立创 EDA 导出的 BOM，与现有库存核对并导出需增购清单。
- **芯片烧录辅助**：查看芯片引脚定义、烧录座接线和 3D 安装演示；桌面端支持串口检测、芯片检测、擦除和 HEX 固件烧录。
- **应用内更新**：桌面端可检查新版本并下载安装。

## 下载安装

前往 [GitHub Releases](https://github.com/UvDream/PCBManage/releases) 下载适合系统的安装包：

- macOS：下载 `.dmg`，打开后将应用拖入「应用程序」。当前发布包为 Apple Silicon（ARM64）版本。
- Windows：下载 `_x64-setup.exe` 安装包。

安装后可在应用首页点击「检查更新」查看并安装新版本。

## 开发环境

### 环境要求

- Node.js 22 或兼容的较新版本
- npm
- Rust stable 工具链
- Tauri 2 所需的系统依赖。macOS 请安装 Xcode Command Line Tools；Windows 请安装 Microsoft C++ Build Tools 和 WebView2 Runtime。

### 安装依赖并启动

在仓库根目录运行：

```bash
npm install
npm run tauri:dev
```

`npm run tauri:dev` 会启动 Vite 开发服务器并打开 Tauri 桌面应用。

仅启动浏览器预览可运行：

```bash
npm run dev
```

浏览器预览适合查看界面；串口芯片烧录功能需要在 Tauri 桌面端运行。

### 常用命令

```bash
npm run build       # 构建前端
npm run tauri:build # 构建桌面应用安装包
npm run preview     # 预览前端生产构建
```

项目使用 Vue 3、Vite、Tauri 2 和 Three.js。电路板方案数据位于 `src/data/schemes/`，3D 模型位于 `public/models/`。

## 发布

向 GitHub 推送 `v*` 格式的版本标签会触发 [GitHub Actions 发布工作流](.github/workflows/release.yml)，构建 macOS ARM64 和 Windows x64 安装包及自动更新所需的签名文件和 `latest.json`。
