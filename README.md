<p align="center">
  <strong>简体中文</strong> | <a href="./README.en.md">English</a>
</p>

# Groupy

**让标签页自己排好队。**

Groupy 是一个轻量的 Chrome 标签页自动分组扩展。打开网页自动归组，规则随你定，配置可导入导出，快捷键一键整理——装完就能用，不需要账号，也不会碰你的网页内容。

<p align="center">
  <img src="docs/popup.png" width="340" alt="Groupy 弹窗：一键整理、展开/收起、撤销" />
</p>

## 🚀 30 秒上手

### 安装

1. 下载或克隆这个仓库
2. 打开 `chrome://extensions`，右上角开启「开发者模式」
3. 点「加载已解压的扩展程序」，选择**包含 `manifest.json` 的目录**
4. 把 Groupy 固定到工具栏，收工

> 需要 Chrome 102+；Edge 等 Chromium 内核浏览器同样可用。扩展不需要任何第三方依赖，也没有构建步骤。

### 用起来

打开几个标签页，它们会自动按二级域名归组（`www.bilibili.com` 和 `live.bilibili.com` 会进同一组）。然后：

| 想做的事 | 怎么做 |
| --- | --- |
| 立刻整理当前窗口 | `Alt+Shift+G`（Mac 为 `Option+Shift+G`） |
| 展开 / 收起所有分组 | `Alt+Shift+T`，一个键切换 |
| 看统计、开关自动分组、撤销 | 点工具栏图标 |
| 只整理某一个标签 | 标签上右键 →「只整理此标签页」 |
| 修改快捷键 | `chrome://extensions/shortcuts` |

第一次安装没有自定义规则，所有网站按域名分组。想试试规则、颜色和置顶，把 [`examples/groupy.config.jsonc`](examples/groupy.config.jsonc) 导入进去：

> 弹窗 →「规则与配置」→「配置文件」→ 选择文件 →「校验并导入」

## ✨ 它能做什么

- 🧩 **自动归组**：新标签打开后自动进入对应分组，按二级域名兜底，`com.cn`、`co.uk`、`github.io` 这类多段后缀也认识。
- 🎯 **规则优先**：域名后缀、精确主机、通配符、正则四种匹配方式，按规则顺序第一条命中生效；一个规则可以把多个域名收进同一组（比如把 ChatGPT、Claude、豆包都塞进「AI」）。
- 🎨 **颜色不打架**：规则可以指定颜色；自动取色会避开同窗口已用的颜色，一键整理还会把撞色的域名组重新配色。
- 📥 **配置即文件**：JSONC 格式，支持注释和尾逗号；导入前逐条校验，支持替换/合并、自动备份与回滚，随时导出分享。
- ⌨️ **顺手**：整理、展开/收起两个快捷键，弹窗按钮上直接显示当前键位。
- 🧹 **可后悔**：撤销上次整理；一键整理会把当前窗口完整重新归置，自动分组则不会动你手动整理过的标签。
- 🙈 **白名单模式**：只想让规则命中的网站分组？打开 `rulesOnly`，其余标签保持原样。
- 🪶 **真的轻**：扩展本身约 90 KB，零依赖、零网络请求、零 content script。

## 🎛️ 配置（想折腾再看）

配置文件是 **JSONC**：标准 JSON 之外允许 `//`、`/* */` 注释和尾逗号。完整示例见 [`examples/groupy.config.jsonc`](examples/groupy.config.jsonc)。

```jsonc
{
  "version": 1,
  "options": {
    "autoGroup": true,
    "rulesOnly": false,
    "groupOrder": "rule"
  },
  "exclude": ["localhost", "127.0.0.1"],
  "rules": [
    {
      "title": "AI",
      "color": "blue",
      "domains": ["chatgpt.com", "claude.ai", "doubao.com", "qwen.ai", "qianwen.com"]
    },
    {
      "title": "GitHub",
      "color": "grey",
      "domains": ["github.com"]
    }
  ]
}
```

设置页里也可以直接编辑规则、调整顺序和颜色：

<p align="center">
  <img src="docs/rules.png" width="760" alt="设置页中的分组规则编辑" />
</p>

### 匹配顺序

1. `exclude` 里的主机（及其子域）→ 永不分组
2. `rules` 从上到下第一条命中的规则
3. 都没命中 → 按二级域名分组；如果开了白名单模式（`rulesOnly`），这一步跳过，标签保持原样
4. 固定标签、`chrome://` 等内部页面、扩展页、`file://`、新标签页 → 跳过

### `options`

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `autoGroup` | `true` | 新标签页自动归组 |
| `collapse` | `false` | 新建分组默认折叠 |
| `skipPinned` | `true` | 跳过固定标签页 |
| `respectManualGroups` | `true` | **自动分组**时不动已分组的标签；一键整理不受此限制 |
| `rulesOnly` | `false` | 白名单模式：只分组规则命中的网站 |
| `minTabs` | `1` | 组内至少 N 个标签才建组（1–10） |
| `groupOrder` | `"rule"` | `"rule"` 整理时按规则顺序排列分组；`"keep"` 保持原位置 |
| `colorMode` | `"hash"` | 未指定颜色时：`"hash"` 按标题稳定取色，`"order"` 按建组顺序轮换；都会避开已用颜色 |
| `expandCollapseScope` | `"window"` | 展开/收起快捷键作用于 `"window"` 或 `"all"` 窗口 |

### `rules[]`

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `title` | 否 | 分组标题，同时作为分组身份；缺省取第一个域名，同名规则会报错 |
| `color` | 否 | `grey` `blue` `red` `yellow` `green` `pink` `purple` `cyan` `orange` |
| `domains` | 否 | 域名后缀匹配，包含所有子域，例如 `github.com` |
| `exact` | 否 | 精确主机匹配，子域不命中 |
| `patterns` | 否 | 通配符，`*` 匹配任意字符，例如 `*.example.com` |
| `regex` | 否 | JS 正则，直接匹配主机名 |
| `collapse` | 否 | 该规则新建分组时是否折叠，覆盖全局 `collapse` |

一条规则内多个匹配字段是「或」的关系，至少要写一个。规则顺序既是匹配优先级，也是整理后的分组排列顺序。

### 想把某个组置顶？

把它的规则放在 `rules` 第一位即可（AI 置顶就写最前面）。Chrome 没有「移动分组」API，排序是靠移动整组标签实现的；固定标签页永远在最前。排序只发生在「一键整理」时，自动归组不会打乱布局。

### 导入 / 导出

- 设置页可以**选择文件、拖入文件或直接粘贴**配置
- 支持**替换**或**合并**（按标题去重追加，选项保持现状）
- 校验失败会精确到 `rules[2].color` 这样的位置，不会写坏现有配置
- 导入前自动备份上一版，可一键回滚；也可以下载/复制当前配置分享给别人

## ❓ 常见问题

<details>
<summary>一键整理和自动分组有什么区别？</summary>

自动分组只处理**新打开/刚导航、且尚未分组**的标签，遵循「不动手动分组的标签」。

一键整理（快捷键 / 弹窗 / 右键）是**完整重新归置**：当前窗口所有非固定标签都会按当前规则重新分配，包括已经在分组里的。没有规则匹配的自定义分组会被按域名重组，空组随之消失；白名单模式下未命中的标签则保持原样。
</details>

<details>
<summary>为什么有些标签没进规则分组？</summary>

按顺序检查：它是否在 `exclude` 里、是否固定标签、是否属于 `chrome://` 等内部页面、对应规则的域名列表里有没有它。开了白名单模式时，只有规则命中的标签才会分组。

如果点击整理时标签还在加载，Groupy 会先用 `pendingUrl` 判断，并在约 1.5 秒后自动补整理一次。
</details>

<details>
<summary>为什么分组颜色会重复？</summary>

自动取色会避开同窗口已用的颜色和规则固定色，一键整理还会修正已经撞色的域名组，所以三四个组正常不会重复。Chrome 只有 9 种分组颜色，超过 9 个组时就无法避免了。
</details>

<details>
<summary>手动整理好的分组，被一键整理拆了？</summary>

这是预期行为：一键整理就是按当前规则做一次完整对账，没有「保留自定义分组」的开关。日常自动分组仍然会保护你手动分组的标签；想保留自定义布局，就不要对那个窗口点整理。
</details>

<details>
<summary>快捷键没反应？</summary>

可能被系统或其它扩展占用了。去 `chrome://extensions/shortcuts` 重新录制；弹窗按钮右侧和设置页都会显示当前实际生效的键位，没绑定会显示「未绑定」。
</details>

<details>
<summary>会读取我的网页内容吗？</summary>

不会。Groupy 只读取标签页的 URL 和标题用于分组判断，不注入 content script，不联网，所有配置只保存在本机浏览器里。
</details>

## ⚠️ 小提醒

- 分组以**标题**识别：手动重命名某个分组后，规则下次会新建一个组，旧组会保留。
- 撤销只恢复标签的分组归属，不恢复排列顺序。
- 浏览器不允许扩展监听磁盘文件，改完本地配置文件需要重新导入一次。
- 固定标签页始终在最前，分组排在它后面。
- 只处理 `http(s)` 页面；Chrome 只有 9 种分组颜色，超过 9 个组时颜色会重复。

## 🛠️ 开发与测试

没有构建步骤，改完代码在 `chrome://extensions` 点刷新即可。

```bash
# 单元测试 + mock chrome 的 Service Worker 集成测试
node --test "tests/*.test.mjs"

# 语法检查
node --check src/background.js
```

```
manifest.json
src/        分组规划、匹配、执行、存储、Service Worker
popup/      工具栏弹窗
options/    设置页
shared/     共用样式（含深色模式）
examples/   示例配置
docs/       README 截图
icons/      扩展图标
tests/      57 项测试
```

---

如果 Groupy 让你的标签栏清爽了一点，给个 ⭐ 吧。
