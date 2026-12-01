# 更新日志 (Changelog)

## v0.1.2 (2026-12-01)

### 新增与修复
- **联网自动更新**：接入 `electron-updater`，支持从 GitHub Releases 检查、下载并重启安装新版本；在右上角「设置与更新」弹窗中提供**自动检查更新开关**与手动检查按钮。
- **发布流程修复**：修复 GitHub Actions 在打 tag 构建时 `electron-builder` 因缺少 `GH_TOKEN` 提前尝试发布导致的失败问题，确保 `.exe` 安装包与 `latest.yml` 正常发布到 GitHub Releases。

---

## v0.1.1 (2026-12-01)

### 新增与优化
- **双栏同步滚动**：在双栏模式下，拖动源码区或预览区时自动按比例双向同步滚动位置。
- **双栏宽度自由调整**：在双栏中间新增可拖拽分隔条（支持 `20% ~ 80%` 比例调整），双击分隔条可一键恢复 `1:1` 等宽。
- **应用图标**：新增「钢笔尖与 `#` 标题符号」品牌图标，并适配 Windows 主程序、NSIS 安装/卸载向导与桌面窗口图标。

---

## v0.1.0 (2026-12-01)

### 首个可用版本
- 基于 Electron + TypeScript + React + CodeMirror 6 + Marked + DOMPurify 构建 Windows 本地 Markdown 查看与编辑器。
- 支持左侧 Markdown 文件树浏览、双栏 / 仅编辑 / 仅预览视图切换、`Ctrl+S` 手动原子保存。
- 支持 GitHub 风格 Markdown（GFM 表格、删除线、任务列表复选框、代码块语法高亮、GitHub Alerts）。
- 支持相对路径跳转、标题锚点跳转、本地图片安全加载、未保存拦截与外部修改冲突处理。
- 配置 GitHub Actions 自动构建并发布 Windows x64 NSIS 安装包。
