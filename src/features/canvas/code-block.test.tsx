import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TipTapDoc } from '@/domain/schema'
import { CODE_BLOCK_LANGUAGES, codeLanguageLabel } from '@/features/canvas/code-languages'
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
