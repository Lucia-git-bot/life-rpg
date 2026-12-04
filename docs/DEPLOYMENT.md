# GitHub Pages 部署与回滚

当前生产站使用 GitHub Pages 分支发布。初始化时，GitHub Actions 的 Pages 部署记录指向 `main`，线上 HTML 与该分支根目录 `index.html` 一致。继续维护这个入口和现有 `.nojekyll`。仓库新增的 CI 负责测试，发布由已有 Pages 机制处理。

- [正式站](https://lucia-git-bot.github.io/life-rpg/)
- [Pages 设置](https://github.com/Lucia-git-bot/life-rpg/settings/pages)
- [部署与 CI 记录](https://github.com/Lucia-git-bot/life-rpg/actions)
- [初始化时核对的 V1.2 部署](https://github.com/Lucia-git-bot/life-rpg/actions/runs/47381401813)

## 合并并验证

1. 从最新 `origin/main` 建开发分支，运行规则及浏览器回归，再提 PR。检查测试、差异、迁移和隐私风险。
2. 由产品负责人确认并合并。记下合并后 `main` 的提交，在 Actions 中查看对应的 Pages build and deployment，确认完成且成功。
3. 无痕打开生产地址，检查角色大厅、导航、任务与设置入口。测试使用临时配置和合成记录。可在回到本地后下载响应，核对线上 HTML 与该部署提交的 `index.html` 是否一致。若有缓存，待部署完成后重新取证。
4. CI 在 PR 和 `main` 推送时运行。当前 Pages 与 CI 各自运行，合并前由审核人确认 PR 检查结果。

## 回滚

1. 确认出问题的部署提交和上一个可用版本。已有数据格式有变化时，先确认旧版能安全读取新数据，并在测试环境验证导出恢复。
2. 从最新 `main` 建回滚分支，使用 `git revert <commit>` 回退普通或 squash 提交。回退合并提交时核对父提交，再使用 `git revert -m 1 <merge-commit>`。只纳入回滚所需改动。
3. 开回滚 PR，跑测试，由产品负责人审核、合并，再按部署步骤验证。保留提交历史与用户导出的备份。

发布机制说明见 [GitHub Pages 官方文档](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。
