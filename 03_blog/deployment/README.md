# 博客 Docker 部署模板

本目录保留通用 Docker 模板，正式源码位于 `../source/`。先审阅 Compose 的网络、镜像、目录和权限，按实际环境创建自己的本地副本，不直接沿用示例地址。

1. 按 Dockerfile 的构建上下文要求放置博客源码。
2. 从 `.env.example` 创建私有 `.env`，设置自己的管理员密码。
3. 准备持久化的 `data/`、`uploads/`，为容器运行用户授予必要写权限。
4. 备份现有数据后再构建、启动，检查页面、登录、接口及重启恢复。

## 发布包与线上检查

并行修改后，从当前源码准备发布文件，保留已有数据、上传目录和私有配置。首页、后台、`app.js`、`moods.js` 与 `moods.css` 要一起更新；检查临时发布目录的实际内容，避免旧入口遗漏心情模块。

在 `03_blog/source` 目录运行：

```sh
# 上传前检查实际发布包的 public 目录
npm run verify:deployment -- --dir /path/to/release/public
# 发布后检查实际站点；不同访问入口分别执行
npm run verify:deployment -- https://blog.example.test
```

检查会验证首页与后台是否加载心情模块、脚本顺序、历史页路由、样式及历史接口。任一项缺失会返回非零退出码；仅文件上传成功或 HTTP 返回 200 不能表示功能已正确接入。替换前核对服务器文件校验和，发现并行更新时基于最新文件重新合并。

正式源码已包含可选访客分流，使用方式见 `../source/README.md` 与 `../source/routing.example.json`。实际 `routing.json` 保留在部署目录，先填写可信来源与目标，再验证校园、其他大陆和境外入口；该模板不会自动启用分流。

`../deployment_reference/update-china-cidrs.py` 可独立下载公开 APNIC 地址数据；使用 `--output` 指定已有目录中的文件，不会自动启用分流。实际分流配置和访问入口不提交 Git。

## 既有更新记录迁移

`migrate_updates.py` 用于本次博客的七条指定历史记录：保留 ID、日期和配图，将长正文整理为简要日志，并补入本次更新说明。它不会按关键词批量改动其他工作内容，重复执行也不会覆盖后续编辑或重复发布。

```sh
python3 migrate_updates.py /path/to/blog.json
```

默认只预览。应用前停止博客进程并保留数据文件的私有备份，再加 `--apply`；完成后启动博客，确认日志共八条。其他博客实例不应直接运行此迁移。

```sh
python3 -m unittest discover -s . -p 'test_*.py'
```
