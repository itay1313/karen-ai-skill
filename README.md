<div align="center">

# Karen

**Your AI says it's done. Karen has 18 notes.**

A pedantic visual QA skill for Claude Code. She opens your app in a real browser,<br>measures it down to the letters, and tells you exactly what is off and how to fix it.

[![tests](https://github.com/itay1313/karen-ai-skill/actions/workflows/test.yml/badge.svg)](https://github.com/itay1313/karen-ai-skill/actions/workflows/test.yml)
[![version](https://img.shields.io/github/package-json/v/itay1313/karen-ai-skill?color=141413&label=version)](CHANGELOG.md)
[![license](https://img.shields.io/badge/license-MIT-141413)](LICENSE)
[![dependencies](https://img.shields.io/badge/dependencies-0-141413)](package.json)

[Install](#install) · [What she notices](#what-she-notices) · [Makeover](#makeover) · [CI](#in-ci-without-claude) · [Questions](#questions)

<a href="docs/karen.mp4"><img src="docs/karen.gif" alt="Karen circles what is wrong with a surf school's bookings screen, the makeover replaces it, and she has two more notes" width="100%"></a>

</div>

## Install

In Claude Code:

```
/plugin marketplace add itay1313/karen-ai-skill
/plugin install karen@karen-ai-skill
```

She uses the Chrome, Edge or Chromium you already have, and Node 22 or later. There is nothing else to install.

## Use

| You type | She does |
|---|---|
| `/karen:karen http://localhost:3000` | gives the page six notes |
| `/karen:karen review the whole app` | goes through up to 12 screens and compares them |
| `/karen:karen fix` | fixes the notes in your code, then measures again |
| `/karen:karen makeover` | redoes the whole screen, then measures that too |

Or just say "ask Karen to look at this page". She answers in the language you talk to her in.

## What you get

At most six notes, each with a number, a place and a fix:

```
1. Is this written in invisible ink?
   Contrast 2.4:1 (#34b27b on #d1fae5). It needs 4.5:1. (3 places)
   Fix: Darken the text or the ground until it reads.

2. I noticed. Everybody notices. Only I say it.
   Gaps down the list: 6, 11, 6, 6px. One of these is not like the others.
   Fix: Use one gap for all of them (6px), set on the parent, not on the children.

3. Emoji are for my group chat, not for your product.
   7 emoji standing in for icons.
   Fix: One icon family at one stroke weight, or no icons.
```

And a report with every note marked in red pen, ready to send to whoever made the page. That may be you.

![The same screen with six problems circled and numbered in red](docs/marked.png)

When nothing is left to fix, she says so. Then she gives you ideas, and says that they are ideas.

> Wow. This is really beautiful. I measured everything and there is nothing to fix. Give me a minute, I'll think of something.

## Why not just show the AI a screenshot?

A model looking at a screenshot guesses. It suggests "more padding" on a page with perfect padding, and misses the gap that is 5px off. Karen splits the job:

1. **The tape.** A script measures the live page. Distances go to the letters, from cap height to baseline, not to the invisible box around them. That is how a label with "equal" padding still turns out to sit too low.
2. **The eye.** Claude looks at the screenshots, throws out what was done on purpose, and adds what no tape can find: numbers that don't add up, one thing with three names.
3. **The mouth.** Six notes. If only three are real, you get three.

## What she notices

| | |
|---|---|
| **Too close** | text against a box, a picture, the window's edge, or other text |
| **Not in the middle** | labels in buttons and rows, icons beside words |
| **Uneven** | gaps in a list, air above and below a section, the distance from a heading to its text |
| **Almost** | almost aligned, almost the same height, almost the same grey, 15px beside 16px |
| **Hard to read** | contrast, also over photos and gradients, tight lines, long lines, tiny text, one lonely word on the last line |
| **Broken** | sideways scroll, cut letters, text over text, squashed pictures, Lorem |
| **Nobody read it again** | links that go nowhere, last year's copyright, two kinds of quotation marks, a word written twice |
| **Made by a machine** | violet gradients, gradient text, emoji as icons, everything centred |
| **Screens that disagree** | a heading that is 48px on three screens and 44px on the fourth |

She checks a desktop and a phone, and goes through the page with the keyboard. She reads right-to-left pages from the right, and measures Hebrew by Hebrew letters.

## Makeover

Sometimes the notes are all fixed and the page is still ugly. A makeover asks what the screen is for, and builds that. Every feature, number and link stays.

| Before: 18 notes | After: none |
|---|---|
| ![A dashboard with a violet gradient, emoji icons and four equal cards](docs/before.png) | ![The same day drawn on the tide, with each lesson sitting on the water at its hour](docs/after.png) |

A surf school's day depends on the tide, so the day sits on the tide. Open [before](examples/surf/before.html) and [after](examples/surf/after.html) and compare the code. The school is made up, and the "before" was made bad on purpose.

## In CI, without Claude

The tape works on its own:

```bash
npx --yes github:itay1313/karen-ai-skill http://localhost:3000 --strict
```

`--strict` exits with 1 while something is broken. In GitHub Actions, once your app is running:

```yaml
- uses: actions/setup-node@v7
  with: { node-version: 22 }
- run: npx --yes github:itay1313/karen-ai-skill http://localhost:3000 --strict
```

<details>
<summary><b>All options</b></summary>

| Option | |
|---|---|
| `--all` | every note, not only six |
| `--max 10` | another number of notes |
| `--width 1440,768,390` | window widths |
| `--crawl 8` | follow the site's own links |
| `--click ".menu"` | press this first. Can be repeated |
| `--dark` | the dark colours |
| `--cookie "session=..."` | a page behind a login |
| `--scope ".pricing"` | one part of the page |
| `--ignore tiny-text` | leave a rule out |
| `--since old.json` | what was fixed since that report, and what moved by accident |
| `--wait 3000` | more time for a slow page |
| `--out dir` | where the report goes |
| `--json` | the report as JSON |
| `data-karen-ignore` | on an element: keep her away from it |

</details>

## Questions

**Does she send my page anywhere?** The script doesn't. It opens the page in your own browser and writes the report to your disk. Inside Claude Code, Claude sees the screenshots, as it does with any file it reads.

**Does she work on mobile apps?** On web apps at phone size, yes. Not on native ones.

**She is wrong about something.** Then it's a bug, and she would hate that. [Tell us](https://github.com/itay1313/karen-ai-skill/issues/new/choose), with the page and the note.

**Why "Karen"?** It's a joke about being picky. If your name is Karen, you have great taste.

## Contributing

New rules are welcome. Each one needs a page that breaks it and a page that is close but fine. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest.

## Fewer notes next time

Karen finds the odd gap after it's there. [Flash DSM](https://flashdsm.com/?utm_source=karen&utm_medium=readme) gives your agent the design system before it writes the page. Same maker as Karen, and she works fine without it.

## License

[MIT](LICENSE) © Itay Haephrati
