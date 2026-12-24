import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'

/**
 * `docs/spec-ui-nfr.md` §7.3. Only in builds: the dev server needs inline scripts for hot reload.
 * Inline styles are needed by TipTap and Radix, which add small style elements while running.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.github.com",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

function contentSecurityPolicy(): Plugin {
  return {
    name: 'knovites-csp',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
        injectTo: 'head-prepend',
      },
    ],
  }
}

export default defineConfig({
  // Relative, so that the same build works at the root of a domain and in a folder (GitHub Pages).
  base: './',
  build: {
    // The licenses of the bundled libraries require that their text goes along with the app.
    license: { fileName: 'licenses.md' },
  },
  plugins: [react(), tailwindcss(), contentSecurityPolicy()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  // Pre-bundle lazy canvas dependencies in dev mode so navigating to #/n/:id
  // never triggers mid-session 504 Outdated Optimize Dep reloads.
  optimizeDeps: {
    include: [
      '@xyflow/react',
      'fflate',
      '@tiptap/core',
      '@tiptap/static-renderer/pm/react',
      '@tiptap/starter-kit',
      '@tiptap/extension-underline',
      '@tiptap/extension-link',
      '@tiptap/extension-text-style',
      '@tiptap/extension-text-align',
      '@tiptap/extension-highlight',
      '@tiptap/extension-code-block-lowlight',
      'lowlight',
      'highlight.js/lib/languages/bash',
      'highlight.js/lib/languages/c',
      'highlight.js/lib/languages/cpp',
      'highlight.js/lib/languages/javascript',
      'highlight.js/lib/languages/json',
      'highlight.js/lib/languages/python',
      'highlight.js/lib/languages/x86asm',
    ],
  },
})
