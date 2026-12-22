import { createElement, useEffect, useMemo, useRef, useState } from 'react'
import { CHECK_ICON, COPY_ICON, ICON_SVG_ATTRS } from '@/features/canvas/code-block-view'
import { highlightCode } from '@/features/canvas/code-highlight'
import { codeLanguageLabel } from '@/features/canvas/code-languages'
import { en } from '@/i18n/en'

const COPIED_RESET_MS = 1500

const toReactProps = (attrs: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    Object.entries(attrs).map(([name, value]) => [
      name.startsWith('aria-')
        ? name
        : name.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase()),
      value,
    ]),
  )

/** Same SVG as the editor node view builds with DOM APIs (identical markup in both modes). */
function Icon({ shapes }: { readonly shapes: typeof COPY_ICON }) {
  return createElement(
    'svg',
    toReactProps(ICON_SVG_ATTRS),
    shapes.map(([tag, attrs], index) => createElement(tag, { key: index, ...toReactProps(attrs) })),
  )
}

export interface StaticCodeBlockProps {
  readonly language: string | null
  readonly code: string
}

/**
 * Static code block (`FR-TXT-03`): same `<pre><code>` box as the editor, plus a hover overlay with
 * the language and a copy button. The overlay is absolutely positioned so static and edit layouts
 * stay identical (`FR-TXT-08`).
 */
export function StaticCodeBlock({ language, code }: StaticCodeBlockProps) {
  const segments = useMemo(() => highlightCode(language, code), [language, code])
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    [],
  )

  const copy = async (event: React.MouseEvent) => {
    event.stopPropagation()
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setCopied(false), COPIED_RESET_MS)
    } catch {
      // Clipboard permission denied / unavailable: nothing to do (the code stays selectable).
    }
  }

  const languageClass = language ? `language-${language}` : undefined
  return (
    <div className="knovites-code-block" data-language={language ?? undefined}>
      <pre>
        <code className={languageClass}>
          {segments.map(({ text, className }, index) =>
            className ? (
              <span key={index} className={className}>
                {text}
              </span>
            ) : (
              text
            ),
          )}
        </code>
      </pre>
      <div className="knovites-code-actions nodrag nopan" contentEditable={false}>
        <span data-testid="code-block-language" className="knovites-code-language">
          {codeLanguageLabel(language)}
        </span>
        <button
          type="button"
          data-testid="code-block-copy"
          data-copied={copied ? 'true' : undefined}
          aria-label={copied ? en.canvas.code.copied : en.canvas.code.copy}
          title={copied ? en.canvas.code.copied : en.canvas.code.copy}
          className="knovites-code-copy nodrag nopan"
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onClick={(event) => void copy(event)}
        >
          <Icon shapes={copied ? CHECK_ICON : COPY_ICON} />
        </button>
      </div>
    </div>
  )
}
