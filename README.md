# Groupy

轻量的 Chrome 标签页自动分组扩展。按二级域名或自定义规则自动归组，支持配置文件批量导入、快捷键一键整理、一键展开/收起所有分组。

- **零依赖**：原生 JS + 原生 CSS，无框架、无构建步骤、不联网
- **权限最小**：只用 `tabs` / `tabGroups` / `storage` / `contextMenus`，不申请 `<all_urls>`，不注入页面脚本
- **体积小**：整个扩展约 90 KB（含图标）
- **数据本地**：配置保存在浏览器本地，不上传任何数据

需要 Chrome 102 或更高版本（Edge 等 Chromium 内核浏览器同样可用）。

---

## 安装

1. 打开 `chrome://extensions`
2. 右上角开启「开发者模式」
3. 点击「加载已解压的扩展程序」，选择本目录（包含 `manifest.json` 的那一层）

建议把扩展图标固定到工具栏，方便查看统计和手动整理。

## 使用

| 操作 | 默认快捷键 | 说明 |
| --- | --- | --- |
| 整理当前窗口 | `Alt+Shift+G`（Mac 为 `Option+Shift+G`） | 按规则把未分组的标签归组，并按规则顺序排列分组 |
| 展开 / 收起所有分组 | `Alt+Shift+T` | 同一个键切换：还有展开的组就全部收起，全部已收起则全部展开；作用于当前窗口（可在设置中改为所有窗口） |

快捷键可在 `chrome://extensions/shortcuts` 重新录制。与系统或其它扩展冲突时，Chrome 可能不会绑定默认值，请在那里检查。

其它入口：

- **工具栏弹窗**：当前窗口标签数 / 分组数 / 规则数、自动分组开关、一键整理、展开/收起、撤销上次整理、进入设置；按钮右侧会直接显示当前生效的快捷键（未绑定时提示「未绑定」）。
- **右键菜单**：整理本窗口、只整理此标签、展开/收起所有分组。

自动分组只处理**新打开或刚导航到新地址、且尚未分组**的标签，不会把你手动放进分组的标签抢走（`respectManualGroups`）。

一键整理（快捷键 / 弹窗 / 右键「整理本窗口」）则是**完整重新归置**：当前窗口里所有非固定标签都会按规则重新分配，包括已经在分组中的标签。因此手动分组的标签会被规则重新归类，没有规则匹配的自定义分组会被按域名重组（空分组随之消失）。

整理时会尽量把正在导航中的标签也计算进去（使用 `pendingUrl`）；如果点击时标签还没拿到地址，扩展会在约 1.5 秒后自动补整理一次，瞬时的分组 API 失败也会自动重试，不需要再手动点第二次。

## 默认分组规则

命中顺序：

1. `exclude` 中的主机（及其子域）→ 永不分组
2. `rules` 中从上到下第一条命中的规则
3. 都没有命中 → 按**二级域名**分组（`live.bilibili.com` 与 `www.bilibili.com` 同组，`a.b.com.cn` 归到 `b.com.cn`）；如果开启了白名单模式（`rulesOnly`），这一步跳过，标签保持原样
4. 固定标签页、`chrome://` 等内部页面、扩展页面、`file://`、新标签页 → 跳过

内置了一份常见多段公共后缀表（`com.cn`、`co.uk`、`com.au`、`github.io` 等），表外后缀回退为最后两段；可在 `extraSuffixes` 里补充。

新分组的标题 = 规则名称或二级域名；未指定颜色时按标题哈希取色，并自动避开同一窗口里已经用到的颜色（包括规则组的固定颜色），所以 3–4 个组也能尽量保持颜色不同。一键整理还会把已经重复的域名组重新配色。

## 配置文件

支持 **JSONC**：标准 JSON 之外允许 `//`、`/* */` 注释和尾逗号。完整示例见 [`examples/groupy.config.jsonc`](examples/groupy.config.jsonc)。

```jsonc
{
  "version": 1,
  "options": {
    "autoGroup": true,
    "collapse": false,
    "skipPinned": true,
    "respectManualGroups": true,
    "minTabs": 1,
    "groupOrder": "rule",
    "colorMode": "hash",
    "expandCollapseScope": "window"
  },
  "exclude": ["localhost", "127.0.0.1"],
  "extraSuffixes": [],
  "rules": [
    { "title": "GitHub", "color": "grey", "domains": ["github.com"], "patterns": ["*.github.io"] },
    { "title": "AI", "color": "purple", "domains": ["chatgpt.com", "claude.ai"], "collapse": true }
  ]
}
```

### `options`

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `autoGroup` | `true` | 新标签页自动归组 |
| `collapse` | `false` | 新建分组是否折叠 |
| `skipPinned` | `true` | 跳过固定标签页 |
| `respectManualGroups` | `true` | **自动分组**时不动已分组的标签；一键整理不受此限制 |
| `rulesOnly` | `false` | 白名单模式：只分组规则命中的网站，其余标签保持原样 |
| `minTabs` | `1` | 组内至少 N 个标签才建组（1–10） |
| `groupOrder` | `"rule"` | `"rule"` 整理时按规则顺序排列分组；`"keep"` 保持标签原有位置 |
| `colorMode` | `"hash"` | 未指定颜色时：`"hash"` 按标题稳定取色，`"order"` 按建组顺序轮换；两者都会避开同窗口已用颜色 |
| `expandCollapseScope` | `"window"` | 展开/收起快捷键作用于 `"window"` 或 `"all"` 窗口 |

### `rules[]`

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `title` | 否 | 分组标题，同时作为分组身份；缺省时取第一个域名。同名规则会报错 |
| `color` | 否 | `grey` `blue` `red` `yellow` `green` `pink` `purple` `cyan` `orange` |
| `domains` | 否 | 域名后缀匹配，包含所有子域；可写 `github.com` |
| `exact` | 否 | 精确主机匹配，子域不命中 |
| `patterns` | 否 | 通配符，`*` 匹配任意字符（含点），如 `*.example.com` |
| `regex` | 否 | JS 正则，直接匹配主机名 |
| `collapse` | 否 | 该规则新建分组时是否折叠，覆盖全局 `collapse` |

一条规则内多个匹配字段是「或」的关系；`domains` / `exact` / `patterns` / `regex` 至少要有一个。规则按数组顺序匹配，第一条命中生效。

### 把某个分组置顶

规则数组顺序就是整理后的分组排列顺序。把 GitHub 规则放在 `rules` 第一位即可：

```jsonc
"rules": [
  { "title": "GitHub", "color": "grey", "domains": ["github.com"] },
  { "title": "Bilibili", "color": "pink", "domains": ["bilibili.com"] }
]
```

Chrome 没有「移动分组」API，排序是通过移动整组标签页实现的；固定标签页始终在最前，且排序只发生在点击「一键整理」或使用整理快捷键时，自动归组不会打乱你的布局。若想完全关闭排序，把 `groupOrder` 设为 `"keep"`。

### 导入 / 导出

设置页 →「配置文件」：

- 选择文件、拖入文件，或直接粘贴文本
- 可**替换**现有配置，或**合并**（按标题去重追加规则，排除项取并集，选项保持现状）
- 导入前会逐条校验，任何一条有错都不会写入；错误会精确到 `rules[2].color` 这样的位置
- 每次导入前自动备份上一版配置，可点「恢复导入前配置」回滚
- 「下载配置 / 复制配置」导出的文件可直接分享（JSON 格式）

> 浏览器不允许扩展监听磁盘文件的变化，所以修改本地配置文件后需要再导入一次。

## 隐私

- 不读取网页内容，不注入 content script，不发起任何网络请求
- 只读取标签页的 URL 和标题用于分组判断
- 配置与撤销记录只存在本机浏览器存储中

## 开发与测试

无需安装依赖、无需构建：

```bash
# 单元测试（Node 18+）
node --test "tests/*.test.mjs"

# 语法检查
node --check src/background.js
```

测试覆盖域名/公共后缀解析、规则优先级、通配符与正则、配置校验与 JSONC 解析、分组规划、分组执行与排序（使用 mock chrome API）。

修改代码后，在 `chrome://extensions` 点击扩展卡片上的刷新按钮即可生效。

### 目录结构

```
manifest.json
src/
  background.js   Service Worker：事件、消息、快捷键、右键菜单
  grouping.js     分组规划（纯函数）
  apply.js        执行分组与排序（可注入 chrome mock）
  domain.js       主机名与二级域名解析
  rules.js        规则编译与匹配
  config.js       默认值、JSONC 解析、校验、序列化、合并
  storage.js      本地存储读写
popup/            工具栏弹窗
options/          设置页
shared/theme.css  共用样式（含深色模式）
examples/         示例配置文件
tests/            单元测试
tools/            图标生成脚本
```

## 已知限制

- 分组以**标题**识别：手动重命名某个分组后，该规则下次会新建一个组，旧组保留（Chrome 没有给分组打稳定标签的 API）。
- 撤销只恢复标签的分组归属，不恢复标签排列顺序。
- 自动归组只处理未分组的标签；想重新归置已分组标签，用「一键整理」并把 `respectManualGroups` 设为 `false`。
- 分组数量、标签移动受 Chrome 自身限制（例如标签正在拖动时可能移动失败），失败只会跳过该标签，不影响其它操作。
- 仅支持 `http(s)` 页面。
