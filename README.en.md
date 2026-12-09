<p align="center">
  <a href="./README.md">简体中文</a> | <strong>English</strong>
</p>

# Groupy

**Tabs that tidy themselves up.**

Groupy is a lightweight Chrome extension that automatically groups your tabs. Open a page and it lands in the right group. Define your own rules, import a config file, or tidy a whole window with a single shortcut — no account, no page injection, no network calls.

<p align="center">
  <img src="docs/popup.png" width="340" alt="Groupy popup: tidy window, expand/collapse, undo" />
</p>

## 🚀 Up and running in 30 seconds

### Install

1. Clone or download this repository
2. Open `chrome://extensions` and enable **Developer mode**
3. Click **Load unpacked** and select the folder containing `manifest.json`
4. Pin Groupy to the toolbar — done

> Requires Chrome 102+; Edge and other Chromium browsers work too. No dependencies, no build step.

> The extension UI is currently in Chinese; English localization isn't available yet.

### Use it

Open a few tabs and they sort themselves by registrable domain (`www.bilibili.com` and `live.bilibili.com` land in the same group). Then:

| What you want | How |
| --- | --- |
| Tidy the current window | `Alt+Shift+G` (Mac: `Option+Shift+G`) |
| Expand / collapse all groups | `Alt+Shift+T` toggles |
| Stats, auto-grouping toggle, undo | Click the toolbar icon |
| Tidy just one tab | Right-click the tab → “Tidy this tab” |
| Change shortcuts | `chrome://extensions/shortcuts` |

On first install there are no custom rules, so every site is grouped by domain. To try rules, colors and pinning, import [`examples/groupy.config.jsonc`](examples/groupy.config.jsonc):

> Popup → **Rules & settings** → **Config file** → Choose file → **Validate & import**

## ✨ What it does

- 🧩 **Auto-grouping** — new tabs drop into the right group, with a registrable-domain fallback that knows multi-label suffixes such as `com.cn`, `co.uk` and `github.io`.
- 🎯 **Rules first** — domain suffix, exact host, wildcard or regex; the first matching rule wins, and one rule can collect several domains into a single group (ChatGPT, Claude and Doubao into “AI”, for example).
- 🎨 **No color clashes** — rules can set a fixed color; automatic colors avoid colors already used in the window, and a full tidy recolors colliding domain groups.
- 📥 **Config is a file** — JSONC with comments and trailing commas; validated field by field before import, with replace/merge, automatic backup and rollback, and one-click export.
- ⌨️ **Keyboard-friendly** — two shortcuts (tidy, expand/collapse); the popup shows the actual bound keys right on the buttons.
- 🧹 **Regret-proof** — undo the last tidy. A full tidy reconciles the whole window; auto-grouping leaves your manual groups alone.
- 🙈 **Whitelist mode** — only group sites that match a rule (`rulesOnly`), leave everything else untouched.
- 🪶 **Actually lightweight** — about 90 KB, zero dependencies, zero network requests, zero content scripts.

## 🎛️ Configuration (for tinkerers)

The config file is **JSONC**: standard JSON plus `//` and `/* */` comments and trailing commas. Full example: [`examples/groupy.config.jsonc`](examples/groupy.config.jsonc).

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

You can also edit rules, reorder them and pick colors right in the settings page:

<p align="center">
  <img src="docs/rules.png" width="760" alt="Editing rules in the settings page" />
</p>

### Matching order

1. Hosts in `exclude` (and their subdomains) → never grouped
2. First matching rule in `rules`, top to bottom
3. No match → group by registrable domain; with whitelist mode (`rulesOnly`) this step is skipped and the tab is left alone
4. Pinned tabs, `chrome://` pages, extension pages, `file://`, the new tab page → skipped

### `options`

| Field | Default | Description |
| --- | --- | --- |
| `autoGroup` | `true` | Group new tabs automatically |
| `collapse` | `false` | New groups start collapsed |
| `skipPinned` | `true` | Ignore pinned tabs |
| `respectManualGroups` | `true` | **Auto-grouping** leaves grouped tabs alone; a full tidy ignores this |
| `rulesOnly` | `false` | Whitelist mode: only group sites that match a rule |
| `minTabs` | `1` | Only create a group once it has N tabs (1–10) |
| `groupOrder` | `"rule"` | `"rule"`: tidy orders groups by rule order; `"keep"`: don't reorder groups |
| `colorMode` | `"hash"` | `"hash"` picks a stable color per title; `"order"` rotates by creation order; both avoid used colors |
| `expandCollapseScope` | `"window"` | Expand/collapse applies to `"window"` or `"all"` windows |

### `rules[]`

| Field | Required | Description |
| --- | --- | --- |
| `title` | no | Group title, also the group's identity; defaults to the first domain. Duplicate titles are rejected |
| `color` | no | `grey` `blue` `red` `yellow` `green` `pink` `purple` `cyan` `orange` |
| `domains` | no | Suffix match including subdomains, e.g. `github.com` |
| `exact` | no | Exact host; subdomains don't match |
| `patterns` | no | Wildcard, `*` matches anything, e.g. `*.example.com` |
| `regex` | no | JS regex tested against the hostname |
| `collapse` | no | Collapse this rule's new groups, overriding global `collapse` |

Matching fields within a rule are OR'ed; at least one is required. Rule order is both matching priority and display order after a tidy.

### Pin a group to the top

Put its rule first in `rules` (put AI first to pin AI). Chrome has no “move group” API, so ordering works by moving the group's tabs; pinned tabs always stay first. Ordering only happens on a full tidy — auto-grouping never reshuffles your layout.

### Import / export

- Choose a file, drag one in, or paste the config directly
- Replace or merge (merge appends by title and keeps current options)
- Validation points at the exact field (`rules[2].color`) and never corrupts the current config
- The previous config is backed up before import, with one-click restore; download or copy the current config to share

## ❓ FAQ

<details>
<summary>What's the difference between auto-grouping and a full tidy?</summary>

Auto-grouping only handles **new tabs / fresh navigations that aren't grouped yet**, and respects “leave manually grouped tabs alone”.

The tidy action (shortcut / popup / context menu) is a **full reconcile**: every non-pinned tab in the window is reassigned from the current rules, including tabs already in groups. Custom groups that match no rule get regrouped by domain and empty groups disappear; in whitelist mode unmatched tabs stay put.
</details>

<details>
<summary>Why didn't some tabs join my rule group?</summary>

Check, in order: whether the tab is in `exclude`, whether it's pinned, whether it's an internal `chrome://` page, and whether the rule's domain list actually contains it. In whitelist mode only rule matches are grouped.

If the tab was still loading when you hit tidy, Groupy uses `pendingUrl` first and runs one automatic follow-up tidy about 1.5 seconds later.
</details>

<details>
<summary>Why do group colors repeat?</summary>

Automatic colors avoid colors already used in the window and colors pinned by rules, and a full tidy fixes colliding domain groups — three or four groups normally look distinct. Chrome only offers nine group colors, so beyond nine groups repetition is unavoidable.
</details>

<details>
<summary>My manual groups got rearranged by a tidy.</summary>

That's expected: a tidy is a full reconcile, and there is no “keep custom groups” switch. Day-to-day auto-grouping still leaves your manual groups alone; if you want to keep a custom layout, don't tidy that window.
</details>

<details>
<summary>My shortcut does nothing.</summary>

It may be taken by the OS or another extension. Re-record it at `chrome://extensions/shortcuts`; the popup and settings page show the actual bound keys, and “未绑定” means nothing is bound.
</details>

<details>
<summary>Does Groupy read my pages?</summary>

No. It only reads tab URLs and titles to decide grouping. No content scripts, no network calls, and all config stays in local browser storage.
</details>

## ⚠️ Good to know

- Groups are identified by **title**: rename a group manually and the rule will create a new group next time; the old one stays.
- Undo restores which groups tabs belong to, not their order.
- Browsers don't let extensions watch files on disk, so re-import after editing a local config file.
- Pinned tabs always stay first; groups come after them.
- Only `http(s)` pages are handled; Chrome has nine group colors, so more than nine groups will repeat.

## 🛠️ Development & tests

No build step. After changing code, hit reload in `chrome://extensions`.

```bash
# Unit tests + a mock-chrome Service Worker integration test
node --test "tests/*.test.mjs"

# Syntax check
node --check src/background.js
```

```
manifest.json
src/        grouping planner, matching, executor, storage, service worker
popup/      toolbar popup
options/    settings page
shared/     shared styles (including dark mode)
examples/   sample config
docs/       README screenshots
icons/      extension icons
tests/      57 tests
```

---

If Groupy makes your tab strip a little calmer, give it a ⭐.
