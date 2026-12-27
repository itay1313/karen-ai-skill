# Changelog

## 0.2.1 (2026-12-27)

- Fixed a false "broken" note: a text that wraps next to another one is no longer called printed over it. Lines are compared with lines, not boxes with boxes.
- Fixed a false note between pages: text in a footer, a menu, a card or a table is no longer taken for the body text.
- The note about small things to press says how wide and how tall, so a narrow one is no longer "under 40px tall. The smallest is 44px".
- Words drawn as a picture are listed under `look`, and the terminal prints that list. With something left there, a page without notes is no longer called measured and perfect.
- `--since` also says which shared sizes moved, such as a header that grew while something else was fixed. It needs a report made by this version.
- The header is found when a line of news stands above it.

## 0.2.0 (2026-12-27)

- **Makeover.** `/karen:karen makeover` redoes a whole screen around what it is for, keeps every feature, number and link, and then measures the result.
- A before and an after to look at, in `examples/surf`.
- Fixed a false note: menu rows that share one edge are no longer called off-centre.
- The contrast note now fits gradients too, not only photos.

## 0.1.0 (2026-12-25)

- First version: measures a page or a whole app in a real browser and gives six notes with fixes, in the language you speak.
- Compares screens with each other, checks the keyboard, and reads contrast from the pixels under text on pictures.
- A report with every note marked in red pen, and `--since` to see what was fixed.
