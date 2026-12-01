# 申请友链

欢迎交换友链。可以在[友链花园](https://20080618.xyz/#friends)填写表单，也可以提交 GitHub PR。

表单申请由站长在后台审核。PR 经站长审核并合并到 `main` 后，网站每 5 分钟尝试同步一次，自动公开收录；网络异常时会保留已有友链并稍后重试。

## 提交 PR

1. 先把本站加入你的友链页，本站资料见下方。
2. Fork 本仓库，编辑 [`03_blog/source/friend-links.json`](source/friend-links.json)。也可以从[在线编辑入口](https://github.com/potatatoking/j1900_2_server_net/edit/main/03_blog/source/friend-links.json)开始，GitHub 会引导创建 Fork。
3. 在数组末尾追加自己的资料，保留其他人的记录。第一条记录替换空数组 `[]`，已有记录时在两条记录之间加英文逗号。
4. 提交修改，向本仓库的 `main` 分支发起 PR，标题使用「申请友链：站点名称」。在正文中提供已经添加本站的页面链接，可使用[友链 PR 模板](../.github/PULL_REQUEST_TEMPLATE/friend-link.md)。
5. 等待格式检查和站长审核。合并即代表审核通过，不需要再提交表单。

```json
[
  {
    "id": "your-blog",
    "name": "你的站点名称",
    "url": "https://example.com/",
    "description": "一句话介绍你的小站",
    "avatar": "https://example.com/avatar.png",
    "rss": "https://example.com/rss.xml"
  }
]
```

`id` 是唯一编号，使用小写英文字母、数字和短横线，最多 64 字符，收录后不要改动。名称最多 60 字，简介最多 240 字；网址必须完整填写 `http://` 或 `https://`。头像和 RSS / Atom 可选，没有时填空字符串 `""`。不要填写 `status` 等额外字段，收录状态由合并审核决定。

请提供能够正常访问的个人站点与简短介绍，友善交流，认真记录。已有同网址的友链不会重复添加。

## 本站资料

| 项目 | 内容 |
| --- | --- |
| 名称 | 土豆的记事簿 |
| 地址 | https://20080618.xyz/ |
| 简介 | 一颗与世无争的小土豆 |
| 头像 | https://20080618.xyz/assets/uploads/a0fe7f5d-a4e6-4176-8cd3-97a2a808899c.webp |
| RSS | https://20080618.xyz/rss.xml |
| 友链页 | https://20080618.xyz/#friends |

## 站长维护

GitHub Actions 检查 JSON 格式、必填字段、重复编号与网址，以及网址协议。它不代替内容审核；站长确认站点与回链后再合并 PR。

服务器只读取本仓库 `main` 分支中的友链资料，未合并的 Fork 和 PR 不参与收录。后台「同步已合并的友链」可以立即重试同步，已有表单申请与原有友链不受影响。

后台仍可编辑、下架和删除收录的友链。相同 GitHub 资料不会反复覆盖后台修改或恢复已删除的记录。再次合并该条资料的修改时，会更新仍存在的 PR 友链并保留下架状态；从资料文件移除条目时，只会删除由该条 PR 资料导入的记录，不删除原有手动收录的同网址友链。

本地检查：`node 03_blog/source/scripts/validate-friend-links.mjs`。运行服务时设置 `BLOG_FRIEND_PR_SOURCE=local` 可改为读取本地资料文件，适合离线验证；设置 `BLOG_FRIEND_PR_SYNC=0` 可暂停自动轮询，保留站长手动同步。
