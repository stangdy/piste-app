/**
 * The credits for the map on screen, cut to one short line: each owner once, as "© Owner".
 * The full wording is kept for the menu and for screen readers.
 */
export function shortCredit(credits: readonly string[]): string {
  const parts: string[] = []
  for (const credit of credits) {
    const at = credit.indexOf('©')
    const owner = credit
      .slice(at + 1)
      .replace(/\([^)]*\)/g, '')
      .replace(/\bcontributors\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
    const part = at < 0 ? owner : `© ${owner}`
    if (owner && !parts.includes(part)) parts.push(part)
  }
  return parts.join(' · ')
}
