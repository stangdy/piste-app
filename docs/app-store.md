# Getting onto the App Store

## Where things stand (Dec 2026)

- The iPhone app (Capacitor, `ios/App`) runs on Andy's iPhone through Xcode with his free Apple ID. A free install lasts 7 days, then needs putting on again from the Mac.
- The team ID is in `ios/App/team.local`, which is gitignored. It never goes in git.

## Needs the paid Apple Developer Program ($99 a year; Andy enrols)

- **TestFlight**, so friends can install it without a Mac. This comes first.
- **The App Store**, after the trip.
- **Universal Links**, so shared pin and group links open Ma Piste instead of the website. This needs an `apple-app-site-association` file on the site and the Associated Domains setting in the app.
- Installs that last longer than 7 days.

## Before submitting

- A privacy note covering location (and "Always" for friends), what the relay keeps, and that there are no accounts.
- Screenshots, an icon (masters in `brand/`), a description, and the name **Ma Piste**.
- Before charging anything: check IGN's commercial terms, a what3words business licence, and the resort's permission for lift times and webcams.
- The repo is public for now (free GitHub minutes). Andy plans to make it private once the app is finished.
