# Wall Planner for Yuvomi

**English** · [Deutsch](README.de.md)

An interactive family wall calendar for a tablet, as a module for [Yuvomi](https://github.com/ulsklyc/yuvomi). In German Yuvomi it is called **Wandplaner**.

## About this project

**I had this module made for my own family and for exactly what we need at home.** I am not a developer: I describe what we need, and Claude, an AI by Anthropic, writes the code. I share it because it may be useful to others too 🙂

- It is made for our everyday life. It may not fit yours.
- Bug reports and suggestions are welcome.
- I can't promise that I will find the time to work on them, or that anything will be fixed or built.

![Main view with today, tomorrow, tasks, shopping list, birthdays and waste pickups](docs/main.png)

## Not a replacement for Yuvomi's wall mode

Yuvomi has its own wall mode for a paired tablet. This module is not meant to compete with it. That is also why it has its own name, Wall Planner.

- **Yuvomi's wall mode does less on purpose.** It shows the household. On a paired tablet you can also tick off tasks and request rewards. It needs no password on the tablet and has few rights. If that is enough for you, use it.
- **Wall Planner does much more, and that has a price.** Anyone standing at the tablet can add events, tasks, shopping items and birthdays for the whole family, including children who maybe should not. A PIN can protect new entries, but it is not a security feature.

Whether and how Yuvomi takes over any of this is entirely up to its maintainer.

## What it does

- Clock, weather, today, tomorrow, tasks, shopping list, birthdays and waste pickups on one screen
- Tick off tasks and shopping items, with 8 seconds to undo. If it is not clear who did a task, it asks
- Add events, tasks, shopping items and birthdays
- While you type a shopping item, it suggests what you have added before. A tap adds it, in the same category as last time
- Set a reminder for each new event ([limits for repeating events](#reminders))
- Drawing board with a pen for each person; a new drawing shows up as a tile until someone taps "Seen"
- Mirror using the front camera. Nothing is recorded or sent
- Settings behind a PIN with 4 or 6 digits: people, tiles, days ahead, default reminder, shopping list, night brightness
- If you like, the same PIN for new events, tasks, shopping items or birthdays
- German and English, following the language set in Yuvomi

| Board | Settings |
|---|---|
| ![Drawing board with a child's drawing](docs/board.png) | ![Settings with people and tiles](docs/settings.png) |

## Which tablets

Landscape only, dark design only, from 8 inches. The layout adapts to the room it gets, not to the device:

| Room | Layout |
|---|---|
| from 840 pixels wide | three columns |
| less | two columns; if there is little height too, tasks and shopping share a tile with a switch |
| narrow columns or little height | birthdays and waste become one line at the bottom, "Tomorrow" may be folded |
| large wall panels | larger text and buttons, and more entries |

Text never gets smaller than on a 10 inch tablet. If you enlarge the text in the browser or system, the layout changes earlier.

Checked in desktop Chrome at 14 sizes from 637 × 477 to 1920 × 1080 CSS pixels, in part with text enlarged to 130 and 150 %. That should cover common 8 to 12 inch Android tablets, the 11 inch iPad, 10 inch wall displays and 21.5 inch panels. **It has not been tried on all of these devices.** If you use one, [tell us how it looks](../../issues/new/choose).

![The same view on an 8-inch tablet](docs/8-inch.png)

## Requirements

Yuvomi 2.101.1 or later. The module was written against that version.

A module runs in the browser with the session of whoever opens it. Read the code before you install it, as with any module.

## Installation

**From Yuvomi's settings:** if your installation allows it (`MODULES_ALLOW_WEB_INSTALL=true`), paste the address of this repository under Settings → Modules → Add custom module. Then switch the module on under Active modules.

**By hand:** copy the folder `wall-planner` into Yuvomi's `modules/` folder. Yuvomi finds it without a restart.

Open it at `/m/wall-planner`. Add `?kiosk=1` to cover the Yuvomi menu.

**Updating:** nothing updates by itself. Install the new version the same way as before. Yuvomi does not replace a folder you copied by hand; delete it first if you want to switch to installing from the settings.

### Account for the tablet

Create a normal Yuvomi member for the tablet and give it these permissions:

| Module | Permission |
|---|---|
| Wall Planner, Calendar (includes birthdays), Tasks, Shopping | write |
| Notes | write (for the settings) |
| Waste | read |

With only "read" for Wall Planner itself, Yuvomi shows a misleading read-only bar above it. With the Notes permission, the tablet can also read notes that are shared with everyone. Set up the PIN on the tablet itself, so that the settings note belongs to its account.

You can switch the tablet's account off under Settings → People, so that nobody can assign anything to it.

## Settings and PIN

Tap the gear. The first time, you choose a PIN; after that it is asked every time.

In the section "PIN" you can choose which new entries need the same PIN: events, tasks, shopping items, birthdays. All four are off at first.

- Events, tasks and birthdays: tap the plus, enter the PIN, then the form opens.
- Shopping: type first, the PIN is asked when you add the item. After that, you can add more items for 2 minutes without it.
- Ticking off never needs the PIN.
- After 5 wrong attempts there is a pause of 30 seconds.
- If the PIN cannot be read from Yuvomi, whatever it protects stays locked.

The PIN has 4 digits. If you prefer 6, change "PIN length" in the same section: the planner then asks for a new PIN, twice. The way back to 4 digits is the same. The old PIN stays valid until the new one is saved.

**The PIN only applies on the Wall Planner.** Whoever opens Yuvomi itself can still add entries there.

Yuvomi modules have no storage of their own on the server, so the settings and the PIN are kept in a locked Yuvomi note called "Wall Planner – settings (name of the account)" (in German "Wandplaner – Einstellungen (…)"). Only the account that created it and administrators can change it, but **everyone who can read notes can read the PIN**. It keeps small children from changing settings or adding entries. It is not a security feature.

**Several tablets:** give each one its own account, then each has its own PIN and settings. A tablet that has never saved its settings uses those of the oldest note. To separate it, tap the gear, enter that PIN and save once. Tablets with the same account share everything. An update of the module does not touch the notes.

Forgot the PIN? Read it in the tablet's note, or let an administrator change it there, to 4 or 6 digits.

## Reminders

Wall Planner stores the reminder in Yuvomi, and Yuvomi sends it. Yuvomi reminds you of the first occurrence of a repeating event only, no matter where you create it. There is a [request to change that](https://github.com/ulsklyc/yuvomi/discussions/3862).

## Night brightness

Dimming needs [Fully Kiosk Browser](https://www.fully-kiosk.com/) with its JavaScript interface enabled. Limit the interface to your Yuvomi address in Fully's URL whitelist. In other browsers, including Safari on the iPad, this setting does nothing.

## Where data is kept

Everything is in Yuvomi, except the drawing and a copy of the settings (without the PIN), which stay in the tablet's browser. The module contacts no other servers.

## Removing it

Delete the module in Yuvomi's settings, or the folder `modules/wall-planner` if you copied it by hand. Then delete the notes "Wall Planner – settings".

## Yuvomi API used

Read: `dashboard`, `calendar`, `tasks`, `shopping`, `shopping/suggestions`, `birthdays`, `waste/occurrences`, `weather`, `notes`.
Write: `calendar`, `tasks`, `tasks/{id}/status`, `shopping/{id}/items`, `shopping/items/{id}`, `birthdays`, `reminders`, `notes`.

## Questions, bugs, ideas

Please use the [issues](../../issues). How to help: [CONTRIBUTING.md](CONTRIBUTING.md). What changed: [CHANGELOG.md](CHANGELOG.md).

Not affiliated with the Yuvomi project.

## License

[MIT](LICENSE)
