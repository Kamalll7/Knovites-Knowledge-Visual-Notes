import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import python from 'highlight.js/lib/languages/python'
import x86asm from 'highlight.js/lib/languages/x86asm'
import { createLowlight } from 'lowlight'

/**
 * Syntax highlighting for code blocks (`FR-TXT-03`): only the grammars of `CODE_BLOCK_LANGUAGES` are
 * bundled. The live editor (through `CodeBlockLowlight` decorations) and the static renderer (through
 * `highlightCode`) use this same instance, so both modes produce the same spans (`FR-TXT-08`).
 */
const lowlight = createLowlight({ bash, c, cpp, javascript, json, python, x86asm })

type HighlightNode = ReturnType<typeof lowlight.highlight>['children'][number]

/** Longer blocks stay plain: highlighting runs on every keystroke inside a code block. */
export const HIGHLIGHT_MAX_CHARS = 20_000

export interface CodeSegment {
  readonly text: string
  /** Highlight classes of the innermost scope, or `null` for plain text. */
  readonly className: string | null
}

/** Flattens nested scopes; the innermost one wins (e.g. a keyword inside a template string). */
function flatten(nodes: readonly HighlightNode[], className: string | null, out: CodeSegment[]) {
  for (const node of nodes) {
    if (node.type === 'text') {
      out.push({ text: node.value, className })
    } else if (node.type === 'element') {
      const own = node.properties.className
      flatten(node.children, Array.isArray(own) ? own.join(' ') : className, out)
    }
  }
}

/** Unknown languages, plain text, and very long blocks come back as one plain segment. */
export function highlightCode(language: string | null, code: string): CodeSegment[] {
  if (code.length === 0) return []
  if (language === null || code.length > HIGHLIGHT_MAX_CHARS || !lowlight.registered(language)) {
    return [{ text: code, className: null }]
  }
  const out: CodeSegment[] = []
  flatten(lowlight.highlight(language, code).children, null, out)
  return out
}

const toRoot = (segments: readonly CodeSegment[]) => ({
  type: 'root' as const,
  children: segments.map(({ text, className }) =>
    className === null
      ? { type: 'text' as const, value: text }
      : {
          type: 'element' as const,
          tagName: 'span',
          properties: { className: [className] },
          children: [{ type: 'text' as const, value: text }],
        },
  ),
})

/**
 * The lowlight surface used by the editor's `CodeBlockLowlight` decorations, built on the same
 * segments as the static renderer. The extension auto-detects blocks without a known language; here
 * those stay plain ("Plain text" must not be guessed).
 */
export const canvasLowlight = {
  highlight: (language: string, code: string) => toRoot(highlightCode(language, code)),
  highlightAuto: (code: string) => toRoot(highlightCode(null, code)),
  listLanguages: () => lowlight.listLanguages(),
  registered: (language: string) => lowlight.registered(language),
}
