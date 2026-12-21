/** A road as it comes: a piece between two junctions, with its points as [lon, lat, height]. */
export interface Piece {
  main: boolean
  points: [number, number, number][]
}

const key = ([lon, lat]: [number, number, number]) => `${lon.toFixed(6)},${lat.toFixed(6)}`

/**
 * Joins pieces end to end wherever only two of the same kind meet, so that traffic can drive
 * a whole road rather than turning round at every bend where the map happens to split it.
 */
export function joinPieces(pieces: Piece[]): Piece[] {
  const ends = new Map<string, number[]>()
  pieces.forEach(({ points }, i) => {
    for (const end of [points[0]!, points.at(-1)!]) ends.set(key(end), [...(ends.get(key(end)) ?? []), i])
  })
  const used = new Set<number>()
  const joined: Piece[] = []
  /** The one other piece of the same kind that carries on from this end, if just one does. */
  const onward = (end: [number, number, number], from: number) => {
    const here = ends.get(key(end))!
    const others = here.filter((i) => i !== from && !used.has(i) && pieces[i]!.main === pieces[from]!.main)
    return here.length === 2 && others.length === 1 ? others[0]! : null
  }
  for (let start = 0; start < pieces.length; start++) {
    if (used.has(start)) continue
    used.add(start)
    let points = [...pieces[start]!.points]
    for (const forwards of [true, false]) {
      let last = start
      for (;;) {
        const end = forwards ? points.at(-1)! : points[0]!
        const next = onward(end, last)
        if (next === null) break
        used.add(next)
        let more = pieces[next]!.points
        // Each piece may run either way.
        if (forwards ? key(more[0]!) !== key(end) : key(more.at(-1)!) !== key(end)) more = [...more].reverse()
        points = forwards ? [...points, ...more.slice(1)] : [...more.slice(0, -1), ...points]
        last = next
      }
    }
    joined.push({ main: pieces[start]!.main, points })
  }
  return joined
}
