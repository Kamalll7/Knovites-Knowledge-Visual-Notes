/**
 * Code block languages offered by the toolbar (`FR-TXT-03`). Stored verbatim in the `codeBlock`
 * `language` attribute (validated by the schema sanitizer). Syntax highlighting with lowlight awaits
 * owner approval of the dependency (`docs/open-questions.md`, 2026-12-02).
 */
export const CODE_BLOCK_LANGUAGES = [
  { id: 'plaintext', label: 'Plain text' },
  { id: 'c', label: 'C' },
  { id: 'cpp', label: 'C++' },
  { id: 'python', label: 'Python' },
  { id: 'bash', label: 'Bash' },
  { id: 'x86asm', label: 'x86 Assembly' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'json', label: 'JSON' },
] as const

export type CodeBlockLanguage = (typeof CODE_BLOCK_LANGUAGES)[number]['id']

/** Display label; unknown languages (from other editors) are shown as stored. */
export function codeLanguageLabel(language: unknown): string {
  if (typeof language !== 'string' || language.length === 0) return CODE_BLOCK_LANGUAGES[0].label
  return CODE_BLOCK_LANGUAGES.find((l) => l.id === language)?.label ?? language
}
