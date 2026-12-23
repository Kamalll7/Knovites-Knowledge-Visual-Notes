/** Last step of "Reset local data": forgets device preferences and starts the app again. */
export function restartWithoutPreferences(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith('knovites.')) window.localStorage.removeItem(key)
    }
  } catch {
    // Preferences are harmless; the notes and the token are already gone.
  }
  window.location.hash = '#/'
  window.location.reload()
}
