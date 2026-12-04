# LIFE RPG｜自由人生

V1.2 是一个可离线使用的个人成长游戏。任务建议按章节、节奏、周期和记录生成。行动由用户确认，章节通关由现实成果推进。

[打开正式游戏](https://lucia-git-bot.github.io/life-rpg/)

## 开发

GitHub 仓库是正式代码来源。根目录 `index.html` 包含 HTML、CSS 和 JavaScript，既是开发源码，也是 GitHub Pages 发布入口。应用运行无需 Node.js、构建或外部服务。双击文件可以使用，也可以用静态服务器查看。

测试需要 Node.js 22 或更新版本。首次运行浏览器测试时安装 Chromium。

```sh
npm ci
npm test
npx playwright install chromium
npm run test:browser
```

Linux 如果缺浏览器系统依赖，可运行 `npx playwright install --with-deps chromium`。用 `QA_MATCH=E19 npm run test:browser` 可复跑一条浏览器用例。测试使用临时浏览器配置与合成存档。文件地址和正式域名属于不同存储环境，迁移使用应用内 JSON 导出与导入。

## 持续开发

每次从最新 `origin/main` 开独立分支，执行测试、更新文档并开 PR。产品负责人审核后合并。合并后核对 Pages 部署和线上入口。详细流程见 [开发规范](AGENTS.md) 与 [部署说明](docs/DEPLOYMENT.md)。

- [产品与规则](docs/PRODUCT.md)
- [技术架构与测试](docs/ARCHITECTURE.md)
- [后续规划](docs/ROADMAP.md)
- [版本记录](CHANGELOG.md)
