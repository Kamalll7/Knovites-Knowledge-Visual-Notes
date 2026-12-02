import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import type { NodeView } from '@tiptap/pm/view'
import { codeLanguageLabel } from '@/features/canvas/code-languages'
import { en } from '@/i18n/en'

const SVG_NS = 'http://www.w3.org/2000/svg'
const COPIED_RESET_MS = 1500

/** Lucide `copy` / `check` icon geometry, shared by the static (React) and edit (DOM) code blocks. */
export const COPY_ICON: ReadonlyArray<readonly [string, Readonly<Record<string, string>>]> = [
  ['rect', { width: '14', height: '14', x: '8', y: '8', rx: '2', ry: '2' }],
  ['path', { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }],
]
export const CHECK_ICON: ReadonlyArray<readonly [string, Readonly<Record<string, string>>]> = [
  ['path', { d: 'M20 6 9 17l-5-5' }],
]
export const ICON_SVG_ATTRS: Readonly<Record<string, string>> = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': '2',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  'aria-hidden': 'true',
}

function buildIcon(shapes: typeof COPY_ICON): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  for (const [name, value] of Object.entries(ICON_SVG_ATTRS)) svg.setAttribute(name, value)
  for (const [tag, attrs] of shapes) {
    const shape = document.createElementNS(SVG_NS, tag)
    for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, value)
    svg.appendChild(shape)
  }
  return svg
}

function languageOf(node: PMNode): string | null {
  const raw: unknown = node.attrs['language']
  return typeof raw === 'string' && raw.length > 0 ? raw : null
}

/**
 * Editor node view for code blocks: the same DOM as `StaticCodeBlock` (wrapper, `<pre><code>`,
 * hover actions) so static and edit rendering stay pixel-identical (`FR-TXT-08`), plus a working
 * copy button (`FR-TXT-03`). Built with DOM APIs only (no `innerHTML`).
 */
export function createCodeBlockView(initialNode: PMNode): NodeView {
  let node = initialNode
  let resetTimer: ReturnType<typeof setTimeout> | null = null

  const dom = document.createElement('div')
  dom.className = 'knovites-code-block'
  const pre = document.createElement('pre')
  const code = document.createElement('code')
  pre.appendChild(code)

  const actions = document.createElement('div')
  actions.className = 'knovites-code-actions nodrag nopan'
  actions.contentEditable = 'false'
  const label = document.createElement('span')
  label.className = 'knovites-code-language'
  label.dataset['testid'] = 'code-block-language'
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'knovites-code-copy nodrag nopan'
  button.dataset['testid'] = 'code-block-copy'
  actions.append(label, button)
  dom.append(pre, actions)

  const setCopied = (copied: boolean) => {
    const text = copied ? en.canvas.code.copied : en.canvas.code.copy
    button.setAttribute('aria-label', text)
    button.title = text
    if (copied) button.dataset['copied'] = 'true'
    else delete button.dataset['copied']
    button.replaceChildren(buildIcon(copied ? CHECK_ICON : COPY_ICON))
  }

  const render = () => {
    const language = languageOf(node)
    if (language) {
      dom.dataset['language'] = language
      code.className = `language-${language}`
    } else {
      delete dom.dataset['language']
      code.removeAttribute('class')
    }
    label.textContent = codeLanguageLabel(language)
  }

  button.addEventListener('mousedown', (event) => event.preventDefault())
  button.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
    if (!clipboard) return
    void clipboard
      .writeText(node.textContent)
      .then(() => {
        setCopied(true)
        if (resetTimer) clearTimeout(resetTimer)
        resetTimer = setTimeout(() => setCopied(false), COPIED_RESET_MS)
      })
      .catch(() => {
        // Clipboard unavailable: the code stays selectable.
      })
  })

  setCopied(false)
  render()

  return {
    dom,
    contentDOM: code,
    update(next) {
      if (next.type !== node.type) return false
      node = next
      render()
      return true
    },
    stopEvent(event) {
      return event.target instanceof Node && actions.contains(event.target)
    },
    ignoreMutation(mutation) {
      return actions.contains(mutation.target)
    },
    destroy() {
      if (resetTimer) clearTimeout(resetTimer)
    },
  }
}

/** Editor-only extension registering the code block node view through a ProseMirror plugin. */
export const CodeBlockView = Extension.create({
  name: 'knovitesCodeBlockView',
  addProseMirrorPlugins() {
    return [
      new Plugin({ props: { nodeViews: { codeBlock: (node) => createCodeBlockView(node) } } }),
    ]
  },
})
