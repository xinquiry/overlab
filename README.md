# 胡闹实验室

驾驶科研飞机穿梭群岛，在三分钟内完成实验订单。当前版本有 **3 个学科、8 个关卡、24 颗星**，支持单人、单人双控与本地双人同屏。

## 快速试玩

1. 按下方说明运行 `vp run dev`，打开终端显示的本地地址。推荐使用支持 WebGL 2 的浏览器。设备无法启用 WebGL 2 时，可以直接从底部任务栏选关，实验室使用二维画面。
2. 在白礁分析站按空格自动降落，停稳后再按空格进入实验室。也可在航图或底部任务栏选择其他科研站。按 M 展开或收起航图。
3. 点工位自动移动和互动。第一单依次点击泥盐水、过滤架，等加工结束后再点过滤架取出成品，最后点击提交。点击订单可切换追踪目标。
4. 右上角切换操作模式。单人用 WASD 移动，空格互动，Shift 冲刺，双控用 Tab 或 Q 切人。本地双人时 P2 用方向键、回车和右 Shift。实验中按 H 打开手册，Esc 暂停。
5. 结算时自动保存各关最佳成绩与星级。累计 1 至 4 星依次解锁安全规范演练、酸碱隔离室、电磁实验室和磁轨传输带。5 星同时开放离心稳态舱与恒温培养室，7 星开放无菌洁净间。调试时可在网址末尾加 `?unlockAll=1`。进度保存在当前浏览器，换设备或端口前可在图鉴中导出存档。

详见[玩法与关卡设计](docs/gameplay-design.md)。

## 工具链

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
vp run dev
```

## 构建发布

```bash
vp run check
vp run test
vp run build
vp run preview
```

`vp build` 和 `vp dev` 使用项目本地锁定的 Vite+ 工具链。需要执行 `package.json` 中的脚本时使用 `vp run <script>`。

推送到 `main` 或提交 PR 时自动运行检查、测试和生产构建。发布到 GitHub Pages 需手动运行工作流并勾选 `deploy_pages`。

`prototype/legacy.html` 保留了迁移前的单文件版本，便于回归对照。
