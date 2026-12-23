# Friends: what was decided

Live location sharing with friends. These are Andy's decisions; keep to them.

- **No accounts.** Someone starts a group and gets a code, and friends join with the code or an invitation link. Each phone keeps a private secret so it can leave.
- **How long a group lasts:** the starter picks 1 day, 1 week, 2 weeks or no end. When it ends, everything in it is wiped. Only a mark that it ended stays, so its code can't be reused.
- **Only the latest position is kept**, never a history. Positions are wiped after a day even in a group with no end.
- **The relay** (`server/`, a Cloudflare Worker with one Durable Object per group) is the one agreed exception to "no server". It holds groups and positions and nothing else. The app finds it through `VITE_RELAY`.
- **In the background (iPhone app):** sharing keeps going with the phone locked, through background location (`watchAlways` in `app/platform/native.ts`). That needs "Always allow" location, which is asked for only when someone joins a group. Navigating doesn't need it. The website can only share while it's open.
- **Works across platforms:** iPhone app, Android and the website all use the same relay and codes.
- **On the map:** friends show as a 3D puck with their initial, like your own, and you can find the way to them.
