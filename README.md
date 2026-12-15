# 🌐 i18n Jump

[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.80-007ACC?logo=visualstudiocode&logoColor=white)](https://code.visualstudio.com/)
[![License](https://img.shields.io/github/license/francyfrees/vscode-i18n-jump)](LICENSE)
[![Release](https://img.shields.io/github/v/release/francyfrees/vscode-i18n-jump)](https://github.com/francyfrees/vscode-i18n-jump/releases)

一个 VS Code 扩展，让翻译键变回人话：**悬停看文案、`Cmd+点击` 跳词条、行尾常显中文**。前端 Vue / React 和后端 TS / JS 都认，不绑定 i18n 库，函数名和参数位置都能配。

![悬停查看翻译](https://cdn.jsdelivr.net/gh/francyfrees/vscode-i18n-jump@main/docs/hover.png)

![内联回显中文](https://cdn.jsdelivr.net/gh/francyfrees/vscode-i18n-jump@main/docs/inline.png)

![Cmd+点击定位词条](https://cdn.jsdelivr.net/gh/francyfrees/vscode-i18n-jump@main/docs/jump.png)

## 💊 它解决什么

项目上了 i18n 之后，代码里最先消失的是可读性：

- 😱 **满屏都是 key**。页面、表格列、表单、错误码、菜单种子，字符串几乎全是 `xxx.yyy.zzz`。读代码看到的是 `field.iam.role.name`，不是「角色名称」；新同学想从页面结构里找关键词，只能靠猜和一个个搜。
- 😨 **key 名高度相似**。`validation.required` 和 `validation.too_big.string`、`menu.codegen.table` 和 `field.codegen.table`，经常只差一个词；全局搜索一堆结果，改错、改重、拼错都很难当场发现。
- 😰 **键散在多层**。前端 locale、shared 字段、服务端 error.json 各有一份；同一个键还可能有「完整键」和「去掉首段」两种存法，搜索得在几个文件之间来回跳。
- 💀 **大量键没有 `t()`**。表格列的 `label` 由组件运行时翻译，错误码藏在 `def(...)` 的第三个参数，菜单和种子里的显示名直接入库。这些位置搜调用搜不到，只能对着字符串硬找。

改一句文案、确认一个页面的展示、review 一处 diff，都要开两三个文件来回切；看着几乎一样的 key，还得逐字比对。项目越大，这种消耗越明显。

i18n Jump 把「键 → 文案」搬回编辑器：

| 痛点 | 插件怎么解 |
| --- | --- |
| 满屏 key 读不懂 | 悬停列出各语言文案；内联把默认语言直接挂在 key 后面，代码重新能读 |
| 相似 key 找不准 | 悬停显示完整 key 与文案，`Cmd + 点击` 直达词条，不靠肉眼比对 |
| 键散在多层 | 三层词条合成一份索引，任意层写的 key 都能查 |
| 没有 `t()` 的键 | 支持 `label` / `def` / `msg` / 种子等写法，按需配置 |

## ✨ 三个能力

| 能力 | 触发 | 效果 |
| --- | --- | --- |
| 悬停 | 鼠标停在键上 | 按顺序列出所有已配置语言的文案 |
| 跳转 | `Cmd + 点击`（Windows / Linux 为 `Ctrl + 点击`） | 打开默认语言词条所在文件与行 |
| 内联 | 默认开启，状态栏「i18n 中文」可切换 | 键后显示中文，超过 15 字截断 |

## 🔗 全栈翻译链路

词条源文件分三层，扩展合成一份索引：

```
apps/web/src/locales/{zh-CN,en-US}/*.json        页面、菜单、组件
packages/shared/src/i18n/{lang}/modules/*.json   字段标签、校验消息
apps/server/src/i18n/{lang}/*.json               服务端错误消息
```

一个键会在五个位置出现，扩展都能识别：

| 位置 | 写法 | 识别方式 |
| --- | --- | --- |
| Web 调用 | `t('a.b')`、`$t('a.b')`、`i18n.global.t('a.b')` | `keyCalls`（默认已含） |
| Web 对象属性 | `label: 'field.iam.role.name'` | `keyValues: true` |
| shared 错误码 | `def('A0400', 400, 'error.common.bad_request')` | `keyCalls` 加 `def`，`arg: 2` |
| 服务端 / e2e | `msg('validation.required')` | `keyCalls` 加 `msg`，`arg: 0` |
| 种子 / 菜单 | `'menu.codegen.table'`、`'seed.*'` | `keyValues: true` |

**三层词条共用一个索引**，所以前端写 `error.*` 也能跳到服务端词条。数据库行里的键没有源码字面量，扩展看不到；种子源码（`.ts`）可以。

后端效果与前端一致：

![悬停 def() 错误码](https://cdn.jsdelivr.net/gh/francyfrees/vscode-i18n-jump@main/docs/hover-server.png)

![服务端校验消息内联](https://cdn.jsdelivr.net/gh/francyfrees/vscode-i18n-jump@main/docs/inline-server.png)

![Cmd+点击跳到服务端词条](https://cdn.jsdelivr.net/gh/francyfrees/vscode-i18n-jump@main/docs/jump-server.png)

### 🔄 一次请求

```
前端渲染：label / 表格列按键取文案                    ← 悬停可见
前端校验失败：键 validation.required
服务端抛错：def(...) / msg('...')，按语言翻译成 msg   ← 悬停可见
响应 { code, msg } → 前端直接展示，不再翻译
```

翻译只发生在两处：**前端渲染时**、**服务端响应前**。扩展管的是写键的地方。

## 📌 适用范围

| 维度 | 支持情况 |
| --- | --- |
| 前端 | Vue / React / 原生 TypeScript / JavaScript |
| 后端 | TypeScript / JavaScript，NestJS、Express、Bun、Deno 都行；只读源码，不运行 |
| 词条 | JSON；目录、语言名、两种文件名约定可配，默认匹配本项目 |
| 键 | 字符串字面量且带点号（`xx.xx.xx`），注释里的不算 |
| 编辑器 | 仅 VS Code，没有 JetBrains 版本 |

## 📥 安装

1. 从 [Releases](https://github.com/francyfrees/vscode-i18n-jump/releases) 下载 `.vsix`，或 `./build.sh`；装完执行一次 **Developer: Reload Window**。
2. 用 VS Code 打开仓库根目录。
3. 悬停键看文案，`Cmd + 点击` 跳到词条。

默认配置就是本项目的目录布局，不用改。换到别的项目通常只改两项：

```jsonc
{
  "i18nJump.languages": ["zh-CN", "en-US"],
  "i18nJump.localePaths": ["src/locales/{lang}", "locales/{lang}"]
}
```

## 🎛️ 配置

| 配置 | 默认值 | 说明 |
| --- | --- | --- |
| `i18nJump.languages` | `["zh-CN", "en-US"]` | 语言目录名，第一个是默认语言 |
| `i18nJump.localePaths` | 本项目的 4 个目录（见下） | 词条目录，`{lang}` 替换成语言名 |
| `i18nJump.inlineMaxLength` | `15` | 内联最多显示多少字，超出截断 |
| `i18nJump.keyValues` | `false` | 按值识别对象属性上的键 |
| `i18nJump.keyValueIgnoreProps` | `[]` | 这些属性上的字面量不当词条 |
| `i18nJump.keyCalls` | `t` / `$t` / `i18n.t` / `i18n.global.t` | 键出现在哪些调用里 |

### 🔌 调用与参数位置

项目自己的包装函数加一条 `keyCalls`：

```jsonc
"i18nJump.keyCalls": [
  { "call": "t", "arg": 0 },
  { "call": "$t", "arg": 0 },
  { "call": "i18n.t", "arg": 0 },
  { "call": "i18n.global.t", "arg": 0 },
  { "call": "msg", "arg": 0 },   // msg('validation.required')
  { "call": "def", "arg": 2 }    // def('A0400', 400, 'error.common.bad_request')
]
```

`call` 可带点号（`this.$t`、`n.global.t` 都认），`arg` 省略即 0。数组**整体覆盖**默认值，不合并。

### 🏷️ 按值识别

打开 `keyValues` 后，任何点分字符串只要在词条里查得到就算命中：`label: 'field.iam.role.name'`、种子里的 `'menu.codegen.table'`。默认关闭，避免把恰好同名的业务数据当词条。

误报把属性名加进 `keyValueIgnoreProps`，如 `domain`；`v-model`、`table-id` 这类带连字符的模板属性总是跳过。注释里的字符串不算。

### 📁 词条位置

默认查这五个目录（本项目的 `mergeLocaleFile` 规则），不配也能用：

- `apps/web/src/locales/<lang>/`
- `packages/shared/src/i18n/<lang>/`
- `packages/shared/src/i18n/<lang>/modules/`
- `apps/server/src/i18n/<lang>/`
- `mobile/src/locales/<lang>/`

文件名带点（`agent.chat.json`）存完整键，不带点（`common.json`）去掉第一段。两种都查；同一键两种都有时**优先完整键**。

### 🗂️ 多项目与同名键

monorepo 里多个子应用可能有同名但文案不同的键（例如 Web 和移动端各自的 `common.app.name`）。不需要额外配置：扩展会自动比较源码文件与词条文件的路径，优先取与源码共享目录前缀最长的词条，悬停、内联提示、跳转和 `keyValues` 都只使用当前项目的结果；没有更近的词条时再回退全部目录。公共词条目录（如 `packages/shared`）照常生效。

同一目录集合内的查找优先级：带点文件的完整键 → 不带点文件的「文件名 + 叶子路径」；不带点文件的叶子路径保留为旧式根级键写法的兜底。

## 🔍 识别范围

| 写法 | 示例 | 支持 |
| --- | --- | --- |
| 默认调用 | `t('a.b')`、`$t('a.b')`、`i18n.t('a.b')`、`i18n.global.t('a.b')` | ✅ 开箱即用 |
| 带点号的调用名 | `this.$t('a.b')`、`n.global.t('a.b')` | ✅ |
| 包装函数 | `def('A0400', 400, 'error.common.bad_request')` | ✅ 配 `keyCalls`，`arg: 2` |
| 服务端 / e2e | `msg('validation.required')` | ✅ 配 `keyCalls`，`arg: 0` |
| 对象属性 | `label: 'field.iam.role.name'` | ✅ 配 `keyValues: true` |
| 种子 / 菜单 | `'menu.codegen.table'` | ✅ 配 `keyValues: true` |
| 模板字符串 | `` t(`a.${x}`) `` | ❌ 不解析 |
| 无点号的键 | `t('save')` | ❌ 键必须带点 |
| 对象参数 | `formatMessage({ id: 'a.b' })` | ❌ |
| 跨行调用 | `def(\n  'A0400',\n  400,\n  'error.x'\n)` | ❌ 只解析单行 |
| 数据库行 | 菜单、字典 `*_i18n` | ❌ 运行时没有源码字面量 |

## 🚧 限制

- 词条文件只支持上面两种命名约定，别的约定找不到；
- 一条调用只认配置参数里的第一个点分字符串：`msg(ok ? 'a.b' : 'c.d')` 只命中 `a.b`；
- `keyValues` 会把同名词条的业务数据也高亮，用 `keyValueIgnoreProps` 排除；
- 多定义时固定跳默认语言（`languages` 的第一个）；
- 内联提示落在右引号后：`t('key' 文案)`。

## 🧑‍💻 开发

```
extension.js   # 解析、缓存、Hover / Definition / InlayHints
package.json   # 扩展清单
build.sh       # 打包 vsix 并安装
docs/          # README 用图
```

`./build.sh` 打包并安装，`./package.sh` 只打包。发布：打 `v*` tag 触发 GitHub Actions，构建 vsix 并附到 Release。

## 📄 License

[MIT](LICENSE) © 2026 mingliangqiang
