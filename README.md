# AI 游戏集

16 款可以离线玩的浏览器小游戏，包含围棋、五子棋、象棋、军棋、扫雷和坦克动荡。

[在线试玩](https://dishcei666.github.io/ai-games-play/)

## 在本机游玩

下载并解压本仓库，双击根目录的 `index.html`。对局进度、成绩和偏好保存在当前浏览器中。

## 修改与发布

各游戏位于 `games/`，大厅及共享资源位于根目录和 `assets/`。四款棋类共用 `assets/shared/chess.css` 和本地木纹。修改游戏分类或介绍后，编辑 `assets/catalog.js` 并运行 `npm run sync:catalog`。游戏规则与已知边界见 [项目状态](docs/项目状态.md)，更新源文件 `docs/项目状态.json` 后运行 `npm run sync:status`。

开发需要 Node.js 22 或以上版本。运行 `npm ci --ignore-scripts`，再用 `npm run dev` 启动本地预览。常用检查：

```sh
npm run check:syntax
npm run check:catalog
npm run check:status
npm test
npm run build
npm run verify:dist
npx playwright install chromium
npm run test:browser -- --project=desktop-chromium
```

离线发行时复制整个 `dist/` 目录。它可从源码重建，不纳入版本库。发布前先暂存预期文件，再执行 `npm run check:public` 检查 Git 暂存快照，并人工复核差异。不要提交本机存档、录屏、测试报告或个人工作稿。

AI 对照默认使用公开版起点 `db98e0e`，需要本地有这一提交。历史数据中的旧版本号只用于追溯，不能从本仓库检出。保留的围棋与军棋回归数据已去除设备路径和处理器型号，并按依赖顺序重新计算文件摘要；局面、手顺与预期答案保持原样。

GitHub Pages 从 `main` 根目录发布这些 HTML、CSS 和 JavaScript 文件。

本仓库中的软件按 MIT 许可证发布。修改和再分发时请保留版权及许可声明。

[MIT 许可证](LICENSE)
