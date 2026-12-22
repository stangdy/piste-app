/** For comparing names however people type them: "col de l'aiguille" finds "Col de l’Aiguille". */
export const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'").toLowerCase()

/** The things whose names hold what they typed, those that start with it first, at most `most`. */
export function findByName<T extends { name: string }>(all: readonly T[], typed: string, most: number): T[] {
  const wanted = plain(typed.trim())
  if (!wanted) return []
  return all
    .filter((each) => plain(each.name).includes(wanted))
    .sort((a, b) => Number(plain(b.name).startsWith(wanted)) - Number(plain(a.name).startsWith(wanted)))
    .slice(0, most)
}

/** Where they went last first, each once, keeping at most `keep`. */
export function remember(recent: readonly string[], key: string, keep: number): string[] {
  return [key, ...recent.filter((each) => each !== key)].slice(0, keep)
}
