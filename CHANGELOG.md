# Changelog

Versions follow `MAJOR.MINOR.PATCH`. Until 1.0.0, settings or behaviour may still change between minor versions.

## 0.9.0 – unreleased

- PIN with 6 digits instead of 4, if you like: Settings → PIN → PIN length. The planner then asks for the new PIN twice; the way back is the same. Nothing changes for existing PINs
- Every tablet now keeps its own PIN and settings, if it has its own Yuvomi account. Until now all tablets shared one note. Nothing is lost: the existing PIN and settings stay valid until you save the settings on a tablet for the first time. It then gets its own note, and the old one stays as it is
- The name of the account is in the title of the settings note, so that an administrator finds the right PIN
- An administrator who changes the settings in the planner under their own account now changes only their own, no longer those of the tablet. The PIN of a tablet can be changed in its note, as before
- People with a profile picture in Yuvomi are now shown with it instead of the first letter of their name, with an edge in their colour. Without a picture, the letter stays. The pens on the drawing board keep the letter, because there the colour matters
- Settings show the installed version next to the title

## 0.8.0 – 2026-12-31

First public version.

- Today, tomorrow, tasks, shopping list, birthdays, waste pickups and weather on one screen
- Tick off with undo, "Who did it?", forms for events, tasks, shopping items and birthdays
- Suggestions while typing a shopping item: earlier items, added with a tap in the same category as last time
- Drawing board and mirror
- Settings with a PIN, kept in a locked Yuvomi note
- The same PIN for new events, tasks, shopping items or birthdays, if you switch it on
- German and English
- Landscape tablets and wall panels from 8 inches: two or three columns depending on the room, larger text on large panels, respects enlarged system text
