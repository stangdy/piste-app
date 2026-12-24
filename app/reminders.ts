import { byId } from './dom.ts'

interface Reminder {
  colour: string
  /** A number in it. Without one, it is a dot. */
  count?: number
}
/** The first with something to say is the one that shows. */
const ORDER = ['report', 'maps'] as const
const wanted = new Map<(typeof ORDER)[number], Reminder | null>()

/** A small reminder on the corner of the menu button, for something in the menu that wants looking at. */
export function remind(about: (typeof ORDER)[number], reminder: Reminder | null) {
  wanted.set(about, reminder)
  const first = ORDER.map((each) => wanted.get(each)).find((each) => each)
  const button = byId('open-about')
  if (first) button.dataset['badge'] = first.colour
  else delete button.dataset['badge']
  if (first?.count) button.dataset['badgeText'] = String(first.count)
  else delete button.dataset['badgeText']
  button.style.setProperty('--reminder', first?.colour ?? '')
}
