# dsh-oss-usage

> **已停止维护 · 2026-12-21**
>
> 本插件的全部功能（侧栏 OSS 用量区块 + **设置 → OSS 用量** 页）已并入
> [`@dyapple/dsh-rclone`](https://github.com/dengnianchen/dsh-rclone)（rclone 存储插件）。
> 本仓库不再接收更新，现有版本仍可使用，但不再修复问题；请改用 rclone 插件：
>
> ```sh
> dsh plugin --profile web install github:dengnianchen/dsh-rclone#v0.1.0
> ```
>
> 最后一个版本：`v0.1.0-beta.6`。历史版本与本仓库源码仅作留存。

## 功能

- **侧栏区块**：左侧栏底部（用户名那一行之上）一段无框区块，只有一条上分隔线：
  - 每行是 `账户名` + `剩余 / 总计`（如 `10.3 TB / 100 TB`，两侧都带单位；不足 1 TB 时显示 `700 GB / 50 TB`）；
  - 行下细进度条表示**已用**比例，已用 80% 转琥珀色、90% 转红色（越满越危险），金额文字同色；
  - 悬停某行看精确的 `剩余 / 总计 / 已用 / 百分比`；
  - 右上角两个按钮：**刷新**（立即重读，图标转一圈）和**设置**（直接打开本插件的设置页）；
  - 每 30 秒自动重读，窗口重新获得焦点时也会重读；账户多时区块内滚动（约 4 行高）。
- **设置页**：**设置 → OSS 用量**
  - 端点地址输入框（`http://` / `https://` 校验）、刷新间隔（5–3600 秒）、保存 / 恢复默认；
  - 保存后 Host 按新地址重新读取，卡片自动跟上；重载把响应掐断时前端会回读一次确认，不误报失败；
  - 下方**预览**当前端点返回：账户数、合计剩余 / 总计、逐账户行，以及更新时间——改完端点立刻能看到结果对不对。
- **容错**：单个账户失败只影响它自己那一行（显示「读取失败」，悬停看原因），整体仍能显示其它账户；端点整体失败时区块里显示状态码或错误摘要。

## 安装（已停止维护）

不再建议新装。功能已并入 [`dsh-rclone`](https://github.com/dengnianchen/dsh-rclone)，请安装它代替：

```sh
dsh plugin --profile web install github:dengnianchen/dsh-rclone#v0.1.0
```

若只是回看历史版本，最后版本仍是 `github:dengnianchen/dsh-oss-usage#v0.1.0-beta.6`。

## 配置

装在 **设置 → OSS 用量** 里改即可：`endpoint` 与 `refreshMs` 会写进 profile 的
override 行（`~/.dsh/profiles/<profile>/cordis.patch.yml`），保存后该条目重载生效。

```yaml
- id: oss-usage
  name: '@dyapple/dsh-oss-usage'
  config:
    endpoint: http://s-20261029134631-tghmw.ailab-integrate.pjh-service.org.cn/oss-usage
    refreshMs: 30000   # 5000–3600000
```

包内 patch 故意不带 `config`：一旦带上，compose 后首个命中的仍是那行 insert，
配置编辑器写入的 override 会被判定为「被覆盖」而拒绝保存。默认值都在
`index.js`（`endpoint` 同上面的聚合地址、`refreshMs: 30000`、`timeoutMs: 20000`），
所以不配任何 YAML 也能跑；想用 YAML 固定某个值时，按上面的行自己写。

## 端点返回格式

默认端点把几个来源聚合在一起，解析器这些都能吃，所以换镜像或填单个账户的 quota 地址也能用：

| 形状 | 例子 |
| --- | --- |
| 聚合对象 | `{"accounts": {"名": {"total_gb", "used_gb", "available_gb", "used_percent", "ok", "raw"}}, "updated_at"}` |
| 聚合数组 | `{"accounts": [{"account", "total_gb", "used_gb"}]}` |
| SDOC 对象 | `{"success": true, "account_name": "…", "hard_quota": "51200.00 GB", "used": "46250.65 GB"}` |
| SDOC 文本 | `"账户id: … 总可用: 102400.00 GB, 已使用配额: 91842.86 GB"` |

- 单位 `B/KB/MB/GB/TB/PB` 统一换算成 GB 再展示；
- 聚合条目若标注 `ok: false`，会先尝试从它的 `raw` 里把数值捞回来，捞不到才判这一行失败；
- 顺序保持端点返回的顺序，不重排。

## 实现要点

- `index.js`（Host）：读取端点、归一化、缓存 3 秒内的重复请求（多个客户端 + 手动刷新合并成一次），注册两条同源路由：
  两条路由同源围栏一致（拒绝跨站、Origin≠Host）；设置路由是 handler（要 POST），用量路由是 resource（只读）。
  - `GET /api/oss-usage/quota[?force=1]` — 用量快照；
  - `GET|POST /api/oss-usage/settings` — 读/写端点与间隔（写走 profile 配置编辑器）。
  - 两条路由都做同源围栏：拒绝跨站请求、Origin 与 Host 不一致的请求。
- `client.js`（Client）：注册 `sidebar.footer.action`（侧栏区块，order 10）与 `settings.section`（设置页，order 60）两个槽位；客户端模块 id 与包名一致（`@dyapple/dsh-oss-usage`）。
- 这一行**没有声明 `Config` schema**（因此插件列表的配置页是空的）：取值在 `normalizeConfig` 里归一化，
  非法 YAML 值退回默认值，设置页提交的地址与间隔在写盘前也由 Host 校验。要加 schema 就得引入
  `@deepseek-ai/schemastery` 依赖，而开发期 link 安装不会装被 link 包的依赖，所以保持零依赖。
- 打开设置页用的是设置外壳自己注册在 `sidebar.settings` 槽位上的 store（外壳没有对外提供「打开设置」的服务），调用它的 `openSection('oss-usage')`；拿不到时退回 `open()`，再不行退回设置命令的快捷键。

## 开发

```sh
npm test    # tests/host.test.mjs + tests/client.test.mjs
npm run check
```

- `tests/host.test.mjs` 覆盖各种返回形状、配置钳制、两条路由、配置写入与围栏；其中一处会真连端点，端点不可达时该项报 SKIP 而不是失败。
- `tests/client.test.mjs` 用 `tests/react-shim.mjs`（自带的最小 React 替身）把两个界面渲染成文本再断言，不依赖 react-dom，也不依赖浏览器。

改完先装进沙箱（独立 `DSH_HOME`、端口 3098）联调，**不要为了验证重启主 DSH**；发版后才用上面的 tag 规格装进主 DSH。

沙箱里用 `dsh plugin --profile web install <目录>` 装（或 `pnpm add link:…`）就够，
**不要**再往沙箱的 `cordis.patch.yml` 里手写一条同名 `insert`：包内 patch 已经插入
这一行，重复 insert 会让配置编辑器认为该行被覆盖，设置页保存报
`Configuration for "oss-usage" is overridden by a home patch or command-line overlay`。
`dsh plugin install` 之后也别忘了把它加进 `dsh.profile.bundles`。

## 版本

- `0.1.0-beta.6` — 停止维护标记：README 顶部公告、插件描述注明已并入 `@dyapple/dsh-rclone`；无功能改动。
- `0.1.0-beta.5` — 标题前加状态圆点（正常绿 / 超时琥珀 / 无数据红），替代原来的三角警告；右侧时间戳与两个图标与「端砚墨点」同列（按钮间距 2px，右缘外扩 2px）。
- `0.1.0-beta.4` — 标题行对齐「端砚墨点」区块：标题 11.5px/640 主色、时间戳 10.5px 次色、按钮 20px、刷新 16px 细描边、齿轮 14px 同款图形。
- `0.1.0-beta.3` — 超时警告角标从琥珀色圆点改为琥珀色三角形（描边三角 + 感叹号）。
- `0.1.0-beta.2` — 读取超时不再把界面变成报错：保留上次成功的数字，只在标题行显示一个琥珀色警告角标（悬停看原因）；单个账户失败时该行同样保留旧数值。
- `0.1.0-beta.1` — 进入 beta：功能与版面收敛，设置页可改端点与刷新间隔，卡片与设置页数据同源；无已知阻塞问题。
- `0.1.0-alpha.3` — 区块底部留白 6px → 11px，与下方区块拉开距离。
- `0.1.0-alpha.2` — 左右留白加宽到与侧栏其它行一致（8px 列内边距 + 12px 行内边距），刷新与设置按钮之间不再留空隙。
- `0.1.0-alpha.1` — 首个版本：从 test 工作区迁入本仓库，包名改为 `@dyapple/dsh-oss-usage`；侧栏区块改为无框 + 上分隔线，右上角加设置入口；设置写入改用 handler 路由，包内 patch 不再固定 config。