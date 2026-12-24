import type { Box } from './resort.ts'

/** How far the drawn mountains carry on past the ski area's own picture, before the haze has them. Degrees north and east. */
const FURTHER = [0.17, 0.24] as const

/** What far.webp covers, around what terrain.webp does. */
export const farBox = ([south, west, north, east]: Box): Box => [south - FURTHER[0], west - FURTHER[1], north + FURTHER[0], east + FURTHER[1]]
