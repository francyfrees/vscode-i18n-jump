/* eslint-disable @typescript-eslint/no-require-imports -- VS Code 扩展宿主只加载 CommonJS */
// t('...') 的三种辅助：悬停看中英文、Cmd+点击跳到词条、内联回显（手动开关）。
// 词条目录、语言、截断长度、「键在哪个调用里」与「任何能查到词条的字符串」都由设置决定。
const vscode = require('vscode')
const fs = require('node:fs')
const path = require('node:path')

const DEFAULTS = {
  languages: ['zh-CN', 'en-US'],
  localePaths: [
    'apps/web/src/locales/{lang}',
    'packages/shared/src/i18n/{lang}',
    'packages/shared/src/i18n/{lang}/modules',
    'apps/server/src/i18n/{lang}',
    'mobile/src/locales/{lang}',
  ],
  inlineMaxLength: 15,
  // 键所在的调用：函数名 + 键是第几个参数（从 0 开始）。写成字符串等同于 arg 0。
  keyCalls: [
    { call: 't', arg: 0 },
    { call: '$t', arg: 0 },
    { call: 'i18n.t', arg: 0 },
    { call: 'i18n.global.t', arg: 0 },
  ],
  // 对象属性、数组里的字符串（label: 'field.x'）不经过函数调用，按值是否命中词条判断
  keyValues: false,
  // 这些属性/变量名上的字面量不当词条（如 domain: 'wxoa.draft'），排除少数同名值
  keyValueIgnoreProps: [],
}
// 键的形状：至少一段点分，排除 'createdAt'、'A0400' 这类普通字符串
const KEY_SHAPE = /^[\w-]+(?:\.[\w-]+)+$/

const rootOf = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath

/** 当前设置；未配置时用 DEFAULTS。 */
function settings() {
  const cfg = vscode.workspace.getConfiguration('i18nJump')
  return {
    languages: cfg.get('languages', DEFAULTS.languages),
    localePaths: cfg.get('localePaths', DEFAULTS.localePaths),
    inlineMaxLength: cfg.get('inlineMaxLength', DEFAULTS.inlineMaxLength),
    keyCalls: normalizeCalls(cfg.get('keyCalls', DEFAULTS.keyCalls)),
    keyValues: cfg.get('keyValues', DEFAULTS.keyValues) === true,
    keyValueIgnoreProps: normalizeProps(cfg.get('keyValueIgnoreProps', DEFAULTS.keyValueIgnoreProps)),
  }
}

/** 属性名清单：只留非空字符串。 */
function normalizeProps(raw) {
  return (Array.isArray(raw) ? raw : []).filter((p) => typeof p === 'string' && p)
}

/** 过滤掉写坏的条目（缺 call、arg 不是非负整数），全空时退回默认，避免设置写错后扩展静默失效。 */
function normalizeCalls(raw) {
  const calls = []
  for (const item of Array.isArray(raw) ? raw : []) {
    const call = typeof item === 'string' ? item : item?.call
    const arg = Number.isInteger(item?.arg) && item.arg >= 0 ? item.arg : 0
    if (typeof call === 'string' && call) calls.push({ call, arg })
  }
  return calls.length ? calls : DEFAULTS.keyCalls
}

/**
 * 一行里命中的键，按位置排序。每条 keyCalls 给出函数名与参数序号：
 * 在该参数里按源码顺序找第一个字符串字面量，键必须是点分形式。
 * 只做单行解析，跨行书写的调用不认（与旧版一致）。
 */
function findKeysInLine(text, keyCalls) {
  const hits = []
  for (const { call, arg } of keyCalls) {
    let from = 0
    for (;;) {
      const at = text.indexOf(call, from)
      if (at < 0) break
      from = at + call.length
      if (!isCallAt(text, at)) continue
      let i = at + call.length
      while (i < text.length && /\s/.test(text[i])) i++
      if (text[i] !== '(') continue
      const hit = literalInArg(text, i + 1, arg)
      if (hit && !hits.some((h) => h.start === hit.start)) hits.push(hit)
    }
  }
  return hits.sort((a, b) => a.start - b.start)
}

/** 名字前面是标识符字符说明只是更长名字的一部分（submit('x') 里的 t）；点号允许，兼容 this.$t、n.global.t。 */
function isCallAt(text, at) {
  const prev = at > 0 ? text[at - 1] : ''
  return !prev || !/[\w$]/.test(prev)
}

/**
 * 第 index 个参数里的第一个字符串字面量，返回它在行内的起止列。
 * 逗号只在调用参数这一层计数，所以参数里的对象、嵌套调用、字符串内的逗号都不会打断定位。
 */
function literalInArg(text, start, index) {
  let depth = 0
  let arg = 0
  let i = start
  while (i < text.length) {
    const ch = text[i]
    if (ch === '"' || ch === "'" || ch === '`') {
      const close = skipString(text, i)
      if (close < 0) return null
      if (arg === index) {
        const value = text.slice(i + 1, close)
        // 模板串带插值（t(`a.${x}`)）不是字面量键
        if (ch === '`' && value.includes('${')) return null
        return KEY_SHAPE.test(value) ? { key: value, start: i, end: close + 1 } : null
      }
      i = close + 1
      continue
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (!depth) return null
      depth--
    } else if (ch === ',' && !depth) {
      if (++arg > index) return null
    }
    i++
  }
  return null
}

/** 右引号所在列；字符串在本行没结束时返回 -1。转义字符整对跳过。 */
function skipString(text, start) {
  const quote = text[start]
  let i = start + 1
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === quote) return i
    i++
  }
  return -1
}

/**
 * 键值写法：行内字符串字面量，只要在词条里查得到就算命中，覆盖 label: 'field.x'。
 * keyValueIgnoreProps 里的属性不认；带连字符的模板属性（v-model、table-id）直接跳过；注释不算。
 */
function literalHits(text, { keyValues, keyValueIgnoreProps }, sourceFile) {
  if (!keyValues) return []
  const hits = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '/' && text[i + 1] === '/') break
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      if (end < 0) break
      i = end + 2
      continue
    }
    if (ch !== '"' && ch !== "'" && ch !== '`') {
      i++
      continue
    }
    const close = skipString(text, i)
    if (close < 0) break
    const value = text.slice(i + 1, close)
    const prop = contextOf(text, i)
    const allowed = !prop?.includes('-') && !keyValueIgnoreProps.includes(prop ?? '')
    if (
      allowed &&
      (ch !== '`' || !value.includes('${')) &&
      KEY_SHAPE.test(value) &&
      entriesFor(value, sourceFile).length
    ) {
      hits.push({ key: value, start: i, end: close + 1 })
    }
    i = close + 1
  }
  return hits
}

/** 字面量前面是哪个属性/变量：`label: '…'`、`const name = '…'`；认不出返回 null。 */
function contextOf(text, quoteAt) {
  let i = quoteAt - 1
  while (i >= 0 && /\s/.test(text[i])) i--
  if (i < 0) return null
  if (text[i] === ':') i--
  else if (text[i] === '=' && !/[=!<>]/.test(text[i - 1] ?? '') && text[i + 1] !== '=' && text[i + 1] !== '>') i--
  else return null
  while (i >= 0 && /\s/.test(text[i])) i--
  const end = i + 1
  while (i >= 0 && /[\w$-]/.test(text[i])) i--
  return text.slice(i + 1, end) || null
}

/** 一行里的全部命中：配置调用的参数优先，再补上键值写法，同一个字面量只留一条。 */
function hitsInLine(text, { keyCalls, keyValues, keyValueIgnoreProps }, sourceFile) {
  const hits = findKeysInLine(text, keyCalls)
  for (const hit of literalHits(text, { keyValues, keyValueIgnoreProps }, sourceFile)) {
    if (!hits.some((h) => h.start === hit.start && h.end === hit.end)) hits.push(hit)
  }
  return hits.sort((a, b) => a.start - b.start)
}

/**
 * 光标所在位置对应的键；不在任何命中上返回 null。
 * 范围只到右引号，所以内联提示落在键后面：t('key' 文案)。
 */
function keyAt(document, position) {
  const { keyCalls, keyValues, keyValueIgnoreProps } = settings()
  const line = document.lineAt(position.line).text
  for (const hit of hitsInLine(
    line,
    { keyCalls, keyValues, keyValueIgnoreProps },
    document.uri.fsPath,
  )) {
    if (position.character >= hit.start && position.character <= hit.end) {
      return { key: hit.key, range: new vscode.Range(position.line, hit.start, position.line, hit.end) }
    }
  }
  return null
}

/** 某个词条目录集合展开的 (语言, 相对文件) 列表；同一文件只读取一次。 */
function* localeFiles(root, localePaths, languages) {
  const seen = new Set()
  for (const lang of languages)
    for (const template of localePaths) {
      const base = template.replaceAll('{lang}', lang)
      let names
      try {
        names = fs.readdirSync(path.join(root, base))
      } catch {
        continue
      }
      for (const name of names.filter((n) => n.endsWith('.json')).sort()) {
        const rel = `${base}/${name}`
        if (!seen.has(rel)) {
          seen.add(rel)
          yield rel
        }
      }
    }
}

let index = null
let candidateCache = new Map()
let entryCache = new Map()

/** 词条或设置变化后丢弃索引，下次查询时重建。 */
function resetIndex() {
  index = null
  candidateCache = new Map()
  entryCache = new Map()
}

/** 相对工作区路径，统一用 /；不在工作区内返回空串。 */
function relativePath(root, file) {
  if (!file) return ''
  const rel = path.relative(root, file).split(path.sep).join('/')
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : ''
}

/** 词条文件与源码文件共享的路径段数；多项目同名键靠它识别所属子项目。 */
function sharedPrefix(rel, sourceRel) {
  const a = rel.split('/')
  const b = sourceRel.split('/')
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return n
}

/**
 * 全局词条索引。exact 是带点文件的完整键；prefixed 是不带点命名空间文件的
 * 「文件名 + 叶子路径」；legacy 是不带点文件的叶子路径，留给旧版实际命中的根级键写法兜底。
 */
function getIndex() {
  if (index) return index
  index = { exact: new Map(), prefixed: new Map(), legacy: new Map() }
  const root = rootOf()
  if (!root) return index
  const { languages, localePaths } = settings()
  for (const rel of localeFiles(root, localePaths, languages)) {
    let text
    try {
      text = fs.readFileSync(path.join(root, rel), 'utf8')
    } catch {
      continue
    }
    const base = path.basename(rel, '.json')
    const fullKeyFile = base.includes('.')
    const entry = (leaf) => ({ file: path.join(root, rel), line: leaf.line, value: leaf.value, rel })
    for (const leaf of leaves(text)) {
      if (fullKeyFile) addEntry(index.exact, leaf.path, entry(leaf))
      else {
        addEntry(index.prefixed, `${base}.${leaf.path}`, entry(leaf))
        addEntry(index.legacy, leaf.path, entry(leaf))
      }
    }
  }
  return index
}

function addEntry(map, key, entry) {
  const list = map.get(key) ?? []
  list.push(entry)
  map.set(key, list)
}

/** 一个键在所有词条目录里的候选，带匹配类别；同一键多种类别都有时按类别定优先级。 */
function candidatesFor(key) {
  const cached = candidateCache.get(key)
  if (cached) return cached
  const idx = getIndex()
  const candidates = []
  const add = (kind, entries) => {
    for (const entry of entries ?? []) candidates.push({ ...entry, kind })
  }
  add('exact', idx.exact.get(key))
  add('prefixed', idx.prefixed.get(key))
  add('legacy', idx.legacy.get(key))
  candidateCache.set(key, candidates)
  return candidates
}

const KIND_ORDER = ['exact', 'prefixed', 'legacy']

/**
 * 源码文件对应的词条：先按与源码路径共享的目录段数选最近的子项目；
 * 同一项目内按完整键 → 命名空间前缀键 → 叶子键兜底取匹配类别。
 * 悬停、内联提示、跳转与 keyValues 都走这里，避免 Web / Mobile / shared 同名键串台。
 */
function entriesFor(key, sourceFile) {
  const cacheKey = `${sourceFile ?? ''}\u0000${key}`
  const cached = entryCache.get(cacheKey)
  if (cached) return cached
  const candidates = candidatesFor(key)
  let entries = []
  if (candidates.length) {
    const root = rootOf()
    const sourceRel = relativePath(root, sourceFile)
    let pool = candidates
    if (sourceRel) {
      const scored = candidates.map((entry) => ({
        entry,
        score: sharedPrefix(entry.rel, sourceRel),
      }))
      const best = Math.max(...scored.map((item) => item.score))
      if (best > 0) pool = scored.filter((item) => item.score === best).map((item) => item.entry)
    }
    for (const kind of KIND_ORDER) {
      const matched = pool.filter((entry) => entry.kind === kind)
      if (matched.length) {
        entries = matched.map(({ kind: _kind, ...entry }) => entry)
        break
      }
    }
  }
  entryCache.set(cacheKey, entries)
  return entries
}

/** 按设置的语言顺序取第一条：默认语言（第一个）优先。 */
function preferred(key, sourceFile) {
  const entries = entriesFor(key, sourceFile)
  const first = settings().languages[0]
  return entries.find((e) => e.rel.includes(`/${first}/`)) ?? entries[0]
}

/** 同一词条文件同一行只保留一条，避免同一作用域里重复配置目录时重复渲染。 */
function uniqueEntries(entries) {
  const seen = new Set()
  return entries.filter((entry) => {
    const key = `${entry.rel}:${entry.line}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** 逐行维护键栈，产出每个叶子键的路径、行号与值。 */
function* leaves(text) {
  const stack = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const indent = line.length - line.trimStart().length
    if (/^\s*[}\]]/.test(line)) {
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop()
      continue
    }
    const m = /^\s*"((?:[^"\\]|\\.)*)"\s*:\s*(.*)$/.exec(line)
    if (!m) continue
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop()
    const name = JSON.parse(`"${m[1]}"`)
    const rest = m[2].trim()
    if (rest.startsWith('{') || rest.startsWith('[')) {
      stack.push({ name, indent })
      continue
    }
    let value = rest.replace(/,\s*$/, '')
    try {
      value = JSON.parse(value)
    } catch {
      /* 非字符串值按原文显示 */
    }
    yield { path: [...stack.map((s) => s.name), name].join('.'), line: i + 1, value }
  }
}

/** 路径属于哪种语言（按设置的顺序匹配）。 */
function label(rel) {
  return settings().languages.find((l) => rel.includes(`/${l}/`)) ?? ''
}

function activate(context) {
  const selector = [
    { language: 'typescript' },
    { language: 'javascript' },
    { language: 'vue' },
    { language: 'typescriptreact' },
    { language: 'javascriptreact' },
  ]

  // 内联提示默认开启，按工作区记住状态；状态栏可点
  let inline = context.workspaceState.get('i18nJump.inlineOn', true)
  const changed = new vscode.EventEmitter()
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100)
  status.command = 'i18nJump.toggleInline'
  const refreshStatus = () => {
    status.text = inline ? '$(eye) i18n 中文' : '$(eye-closed) i18n 中文'
    status.tooltip = inline ? '翻译内联提示：已开启（点击关闭）' : '翻译内联提示：已关闭（点击开启）'
    status.show()
  }
  refreshStatus()

  context.subscriptions.push(
    status,
    changed,
    vscode.commands.registerCommand('i18nJump.toggleInline', () => {
      inline = !inline
      void context.workspaceState.update('i18nJump.inlineOn', inline)
      refreshStatus()
      changed.fire()
    }),

    vscode.languages.registerHoverProvider(selector, {
      provideHover(document, position) {
        const hit = keyAt(document, position)
        if (!hit) return
        const entries = uniqueEntries(entriesFor(hit.key, document.uri.fsPath))
        const md = new vscode.MarkdownString()
        md.appendMarkdown(`**${hit.key}**\n\n`)
        if (!entries.length) md.appendMarkdown('_没有找到对应词条_')
        for (const e of entries) md.appendMarkdown(`\`${label(e.rel)}\` ${e.value}\n\n`)
        return new vscode.Hover(md, hit.range)
      },
    }),

    vscode.languages.registerDefinitionProvider(selector, {
      provideDefinition(document, position) {
        const hit = keyAt(document, position)
        if (!hit) return
        const target = preferred(hit.key, document.uri.fsPath)
        if (!target) return
        return new vscode.Location(
          vscode.Uri.file(target.file),
          new vscode.Position(target.line - 1, 0),
        )
      },
    }),

    vscode.languages.registerInlayHintsProvider(selector, {
      onDidChangeInlayHints: changed.event,
      provideInlayHints(document, range) {
        if (!inline) return []
        const { inlineMaxLength: max, keyCalls, keyValues, keyValueIgnoreProps } = settings()
        const sourceFile = document.uri.fsPath
        const hints = []
        for (let line = range.start.line; line <= range.end.line; line++) {
          const text = document.lineAt(line).text
          for (const hit of hitsInLine(text, { keyCalls, keyValues, keyValueIgnoreProps }, sourceFile)) {
            const entry = preferred(hit.key, sourceFile)
            if (!entry || typeof entry.value !== 'string') continue
            const value = entry.value.length > max ? `${entry.value.slice(0, max)}…` : entry.value
            const hint = new vscode.InlayHint(new vscode.Position(line, hit.end), value)
            hint.paddingLeft = true
            hints.push(hint)
          }
        }
        return hints
      },
    }),

    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (/\/locales\/|\/i18n\//.test(doc.uri.fsPath)) {
        resetIndex()
        changed.fire()
      }
    }),

    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('i18nJump')) return
      resetIndex()
      changed.fire()
    }),

    // 同一窗口切换工作区时，词条目录跟着换，旧索引必须丢弃
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      resetIndex()
      changed.fire()
    }),
  )
}

module.exports = { activate }
