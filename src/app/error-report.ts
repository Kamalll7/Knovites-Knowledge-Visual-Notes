const FRAME = /([\w.-]+\.(?:js|mjs|ts|tsx))(?:\?[^:\s)]*)?:(\d+):(\d+)/
const MAX_FRAMES = 4

/**
 * Type and place of an error for the local log. The message is left out on purpose: messages of
 * the text editor can quote the note (`docs/spec-ui-nfr.md` §7.4).
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return `Unknown error (${typeof error})`
  const name = /^[A-Za-z]{1,40}$/.test(error.name) ? error.name : 'Error'
  const frames = (error.stack ?? '')
    .split('\n')
    // Chrome writes "    at fn (url)", Firefox and Safari "fn@url". Other lines are the message.
    .filter((line) => /^\s+at |^[^\s@]*@/.test(line))
    .flatMap((line) => {
      const match = FRAME.exec(line)
      return match ? [`${match[1]}:${match[2]}:${match[3]}`] : []
    })
  return [name, ...frames.slice(0, MAX_FRAMES)].join(' < ')
}
