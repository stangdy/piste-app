import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Quoted text inside a call starting at `from`, up to its closing bracket. Comparisons like `=== 'top'` aren't wording. */
function quotedIn(source: string, from: number): string[] {
  const found: string[] = []
  let depth = 0
  for (let i = from; i < source.length; i++) {
    const c = source[i]
    if (c === '(') depth++
    else if (c === ')' && --depth === 0) break
    else if (c === "'") {
      const end = source.indexOf("'", i + 1)
      const before = source.slice(Math.max(0, i - 5), i)
      // Not comparisons, and not settings such as { weekday: 'short' }.
      if (!/([=!]==?|\w:)\s*$/.test(before)) found.push(source.slice(i + 1, end))
      i = end
    }
  }
  return found
}

const files = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? (entry.name === 'languages' ? [] : files(join(folder, entry.name))) : entry.name.endsWith('.ts') ? [join(folder, entry.name)] : [],
  )

/** Every piece of English the app shows: what the code passes to t() or marks with en(), the page's own wording, and the resorts' few words. */
export function allWording(root = '.'): Set<string> {
  const wording = new Set<string>()
  for (const file of [...files(join(root, 'app')), ...files(join(root, 'core'))]) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(/\b(t|en)\(/g)) for (const text of quotedIn(source, match.index + match[1]!.length)) wording.add(text)
    for (const match of source.matchAll(/\btext: '([^']+)'/g)) wording.add(match[1]!)
  }
  const page = readFileSync(join(root, 'app/index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, '')
  for (const match of page.matchAll(/>([^<>]+)</g)) {
    const text = match[1]!.trim()
    if (/[A-Za-z]{2}/.test(text)) wording.add(text.replace(/\s+/g, ' '))
  }
  for (const match of page.matchAll(/\b(aria-label|placeholder|title|alt)="([^"]+)"/g)) wording.add(match[2]!)
  for (const id of readdirSync(join(root, 'resorts'))) {
    const config = JSON.parse(readFileSync(join(root, 'resorts', id, 'resort.json'), 'utf8')) as { emergency?: { name: string; shown: string }[]; baseMaps?: { name: string }[] }
    for (const { name, shown } of config.emergency ?? []) wording.add(name).add(shown)
    for (const { name } of config.baseMaps ?? []) wording.add(name)
  }
  // Names, numbers and codes need no translating.
  for (const text of wording) if (!/[a-z]/.test(text) || /^\+?[\d\s]+$/.test(text)) wording.delete(text)
  return wording
}
