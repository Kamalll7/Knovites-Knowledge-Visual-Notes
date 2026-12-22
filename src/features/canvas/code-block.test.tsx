import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TipTapDoc } from '@/domain/schema'
import {
  canvasLowlight,
  HIGHLIGHT_MAX_CHARS,
  highlightCode,
} from '@/features/canvas/code-highlight'
import { CODE_BLOCK_LANGUAGES, codeLanguageLabel } from '@/features/canvas/code-languages'
import { ActiveTextEditor } from '@/features/canvas/ActiveTextEditor'
import { StaticTextContent } from '@/features/canvas/StaticTextContent'

function codeDoc(language: string | null, text: string): TipTapDoc {
  return {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Before' }] },
      { type: 'codeBlock', attrs: { language }, content: [{ type: 'text', text }] },
    ],
  }
}

describe('code blocks (FR-TXT-03) [T4.5]', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('lists the eight PRD languages with labels', () => {
    expect(CODE_BLOCK_LANGUAGES.map((l) => l.id)).toEqual([
      'plaintext',
      'c',
      'cpp',
      'python',
      'bash',
      'x86asm',
      'javascript',
      'json',
    ])
    expect(codeLanguageLabel('cpp')).toBe('C++')
    expect(codeLanguageLabel(null)).toBe('Plain text')
    expect(codeLanguageLabel('rust')).toBe('rust')
  })

  it('renders a monospace <pre><code> with a language label and a copy button that copies raw code', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const source = 'int main(void) {\n  return 0;\n}'
    const { container } = render(<StaticTextContent doc={codeDoc('c', source)} />)

    const pre = container.querySelector('pre')!
    expect(pre.querySelector('code')).toHaveClass('language-c')
    expect(pre.textContent).toBe(source)
    expect(screen.getByTestId('code-block-language')).toHaveTextContent('C')

    const copy = screen.getByTestId('code-block-copy')
    expect(copy).toHaveClass('nodrag')
    // `nodrag` keeps React Flow's drag filter away; pointer down does not bubble past the root.
    const outerPointer = vi.fn()
    document.body.addEventListener('pointerdown', outerPointer)
    fireEvent.pointerDown(copy)
    expect(outerPointer).not.toHaveBeenCalled()
    document.body.removeEventListener('pointerdown', outerPointer)

    await act(async () => {
      fireEvent.click(copy)
    })
    expect(writeText).toHaveBeenCalledWith(source)
    expect(copy).toHaveAttribute('data-copied', 'true')
  })

  it('does not throw when the clipboard API is unavailable or rejects', async () => {
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    })
    render(<StaticTextContent doc={codeDoc(null, 'x')} />)
    await act(async () => {
      fireEvent.click(screen.getByTestId('code-block-copy'))
    })
    expect(screen.getByTestId('code-block-copy')).not.toHaveAttribute('data-copied', 'true')
  })
})

const SAMPLES: Record<string, { code: string; expected: Record<string, string> }> = {
  c: {
    code: 'int main(void) { return 0; } // end',
    expected: { int: 'hljs-type', '0': 'hljs-number' },
  },
  cpp: { code: 'auto x = nullptr;', expected: { nullptr: 'hljs-literal' } },
  python: { code: 'def leak():\n    return b"A" * 8', expected: { def: 'hljs-keyword' } },
  bash: { code: 'echo "hi" # note', expected: { '# note': 'hljs-comment' } },
  x86asm: {
    code: 'mov rax, 0x3b\nsyscall',
    expected: { mov: 'hljs-keyword', '0x3b': 'hljs-number' },
  },
  javascript: { code: 'const a = `x${new Date()}`', expected: { new: 'hljs-keyword' } },
  json: { code: '{"a": true}', expected: { '"a"': 'hljs-attr' } },
}

describe('syntax highlighting [FR-TXT-03, FR-TXT-08]', () => {
  it('has a sample for, and highlights, every language except plain text', () => {
    const ids = CODE_BLOCK_LANGUAGES.map((l) => l.id).filter((id) => id !== 'plaintext')
    expect(Object.keys(SAMPLES).sort()).toEqual([...ids].sort())
    for (const [language, { code, expected }] of Object.entries(SAMPLES)) {
      const segments = highlightCode(language, code)
      expect(segments.map((s) => s.text).join(''), language).toBe(code)
      for (const [text, className] of Object.entries(expected)) {
        expect(
          segments.find((s) => s.text === text),
          `${language}: ${text}`,
        ).toEqual({ text, className })
      }
    }
  })

  it('never guesses: plain text, unknown languages, and huge blocks stay one plain segment', () => {
    const code = 'int main(void) { return 0; }'
    for (const language of [null, 'plaintext', 'rust', 'constructor']) {
      expect(highlightCode(language, code)).toEqual([{ text: code, className: null }])
    }
    expect(canvasLowlight.highlightAuto(code).children).toEqual([{ type: 'text', value: code }])
    const huge = 'int x;'.repeat(HIGHLIGHT_MAX_CHARS)
    expect(highlightCode('c', huge)).toHaveLength(1)
    expect(highlightCode('c', '')).toEqual([])
  })

  it.each(Object.entries(SAMPLES))(
    'static and live editor render the same <code> markup for %s',
    (language, { code }) => {
      const doc = codeDoc(language, code)
      const fixed = render(<StaticTextContent doc={doc} />)
      const live = render(
        <ActiveTextEditor
          elementId="e_aaaaaaa1"
          initialDoc={doc}
          onChange={() => {}}
          onExit={() => {}}
          onEditorChange={() => {}}
        />,
      )
      const markup = (root: HTMLElement) => root.querySelector('pre code')!.outerHTML
      expect(markup(fixed.container)).toContain('hljs-')
      expect(markup(live.container)).toBe(markup(fixed.container))
    },
  )
})
