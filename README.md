# 胡闹实验室

一个面向浏览器分发的 2D HTML5 游戏原型。

项目从一开始就使用 Vite+ 作为前端工具链入口，使用 pnpm 管理项目依赖。Vite+ 的全局命令是 `vp`，它负责解析项目固定的 Node.js 和 pnpm 版本，并统一提供开发、构建、检查和测试命令。

## 环境要求

- macOS 或 Linux
- Homebrew
- 通过 Homebrew 安装的 Vite+
- Vite+ 管理的 Node.js 24.23.0
- Vite+ 管理的 pnpm 12.25.1

首次配置可以使用：

```bash
brew install vite-plus
```

检查当前环境：

```bash
vp env current
vp env doctor
vp toolchain
```

项目版本约束写在 `package.json` 的 `devEngines` 中。首次进入项目时，Vite+ 会按项目配置选择 Node.js 和 pnpm。

## 本地开发

```bash
vp install
vp dev
```

## 构建发布

```bash
vp build
vp preview
```

`vp build` 和 `vp dev` 使用项目本地锁定的 Vite+ 工具链。需要执行 `package.json` 中的脚本时使用 `vp run <script>`。

GitHub Pages 使用 `voidzero-dev/setup-vp` 初始化相同的 Vite+ 环境，然后运行 `vp build` 生成静态资源。

`prototype/legacy.html` 保留了迁移前的单文件版本，便于回归对照。
