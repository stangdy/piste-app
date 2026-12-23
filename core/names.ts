/**
 * A lift's name as people say it, without the code French maps put in front for its type, such as
 * "TSD6" (a detachable six-seat chairlift) or "TKE" (a drag lift), and the "des" or "du" that is left at
 * the start: "TCD10 des Boisses" is "Boisses". Names without a code are left as they are.
 */
export function liftName(name: string): string {
  const bare = name.replace(/^T[A-Z]{1,3}\d*\s+/, '')
  if (bare === name) return name
  const named = bare.replace(/^(des|du|de la|de l')\s*/i, '')
  return named.charAt(0).toUpperCase() + named.slice(1)
}
