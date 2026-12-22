import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight'
import { FontFamily } from '@tiptap/extension-font-family'
import { Highlight } from '@tiptap/extension-highlight'
import { Link } from '@tiptap/extension-link'
import { TextAlign } from '@tiptap/extension-text-align'
import { Color, TextStyle } from '@tiptap/extension-text-style'
import { FontSize } from '@tiptap/extension-text-style/font-size'
import { Underline } from '@tiptap/extension-underline'
import { StarterKit } from '@tiptap/starter-kit'
import { isAllowedHref, isTextColorToken } from '@/domain/schema'
import { normalizeCanvasFontFamily, normalizeCanvasFontSize } from '@/features/canvas/canvas-fonts'
import { canvasLowlight } from '@/features/canvas/code-highlight'
import { resolveHighlightToken, resolveTextColorCss } from '@/features/canvas/canvas-tokens'

const SemanticColor = Color.extend({
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          color: {
            default: null,
            // Only semantic tokens survive parsing (owner decision 2026-11-27): pasted hex → Auto.
            parseHTML: (element) => {
              const token = element.getAttribute('data-color-token')
              return isTextColorToken(token) ? token : null
            },
            renderHTML: (attributes) => {
              const raw = attributes['color']
              if (!isTextColorToken(raw)) return {}
              const cssVar = resolveTextColorCss(raw)
              if (!cssVar) return {}
              return {
                'data-color-token': raw,
                style: `color: ${cssVar}`,
              }
            },
          },
        },
      },
    ]
  },
})

const SemanticHighlight = Highlight.extend({
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element) =>
          resolveHighlightToken(
            element.getAttribute('data-highlight-token') ?? element.getAttribute('data-color'),
          ),
        renderHTML: (attributes) => {
          const token = resolveHighlightToken(attributes['color'])
          if (!token) return {}
          return {
            'data-highlight-token': token,
            'data-color': token,
          }
        },
      },
    }
  },
})

/** Restricts parsed `font-family` to the curated list (`FR-TXT-01`, `FR-TXT-06`). */
const CuratedFontFamily = FontFamily.extend({
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          fontFamily: {
            default: null,
            parseHTML: (element) => normalizeCanvasFontFamily(element.style.fontFamily),
            renderHTML: (attributes) => {
              const value = normalizeCanvasFontFamily(attributes['fontFamily'])
              return value ? { style: `font-family: ${value}` } : {}
            },
          },
        },
      },
    ]
  },
})

/** Restricts parsed `font-size` to safe pixel values within bounds. */
const SafeFontSize = FontSize.extend({
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (element) => normalizeCanvasFontSize(element.style.fontSize),
            renderHTML: (attributes) => {
              const value = normalizeCanvasFontSize(attributes['fontSize'])
              return value ? { style: `font-size: ${value}` } : {}
            },
          },
        },
      },
    ]
  },
})

/**
 * MIT-only TipTap v3 extensions shared by `@tiptap/static-renderer/pm/react` (`FR-TXT-08`).
 * Zero TipTap Pro extensions.
 */
export function createStaticTipTapExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      codeBlock: false,
      link: false,
      underline: false,
      trailingNode: false,
    }),
    CodeBlockLowlight.configure({ lowlight: canvasLowlight }),
    Underline,
    Link.configure({
      openOnClick: false,
      autolink: false,
      HTMLAttributes: {
        rel: 'noopener noreferrer',
      },
      protocols: ['http', 'https', 'mailto', 'knovites'],
      isAllowedUri: (url) => isAllowedHref(url),
    }),
    TextStyle,
    SemanticColor,
    CuratedFontFamily,
    SafeFontSize,
    SemanticHighlight.configure({ multicolor: true }),
    TextAlign.configure({
      types: ['heading', 'paragraph'],
      alignments: ['left', 'center', 'right'],
    }),
  ]
}

export const STATIC_TIPTAP_EXTENSIONS = createStaticTipTapExtensions()
