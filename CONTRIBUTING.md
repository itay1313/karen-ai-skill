# Contributing

Thank you. Karen has notes, but she means well.

## Run it

You need Node 22 or later and Chrome, Edge or Chromium. There is nothing to install.

```bash
git clone https://github.com/itay1313/karen-ai-skill
cd karen-ai-skill
npm test
node skills/karen/scripts/karen.mjs examples/surf/before.html --all
```

To try your copy inside Claude Code: `claude --plugin-dir .`

## Where things are

| | |
|---|---|
| `skills/karen/SKILL.md` | what Claude does, step by step, and how Karen talks |
| `skills/karen/references/eye.md` | what to look for that can't be measured |
| `skills/karen/scripts/probe.js` | the rules. Runs inside the page |
| `skills/karen/scripts/karen.mjs` | opens the browser, picks the notes, compares screens |
| `skills/karen/scripts/report.mjs` | the HTML report |
| `test/karen.test.mjs` | a pair of pages for every rule |

## Adding or changing a rule

1. Write two small pages in the tests first: one that breaks the rule, and one that is close but fine. The second one matters more. A false note is worse than a missed one.
2. Measure to the letters, not to the box around them.
3. Give a number and a fix. "Feels off" is not a note.
4. Run it on a few real sites with `--all` and read every note it gives. If one is wrong, the rule isn't ready.

## Ground rules

- No dependencies. Karen runs with what is already on the computer.
- Nothing leaves the computer. She opens the page she was given and that's all.
- She jokes about pages, never about people.
