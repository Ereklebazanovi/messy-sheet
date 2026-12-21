# Messy Sheet for desktop

Drop an Excel or CSV file that a client sent. The app finds the columns, marks every cell that could be read
wrongly and saves the good rows as a clean file. It is built on the
[messy-sheet](https://www.npmjs.com/package/messy-sheet) package.

![A price list with six marked cells and the list of problems next to it](docs/screenshot.png)

- **Fix the file where it lives.** Open it in Excel, correct a cell, save. The app sees the change and the problem
  disappears from the list.
- **Correct a column once.** Say that "Boxes" means stock, and the next file with "Boxes" is understood.
- **Nothing is guessed or lost silently.** "1,200" is a question, not a number. After saving, the app says how many
  rows were left out.
- **The original is never changed.** The app refuses to save over it.

## Run it

There is no installer yet. With Node 22.12 or newer:

```sh
cd desktop
npm ci
npm start
```

## How it is built

| Part | What it does |
| --- | --- |
| [src/main](src/main) | The window, following the file on disk, the save dialog. The only part that can touch files. |
| [src/preload](src/preload) | The four calls that the page is allowed to make |
| [src/renderer](src/renderer) | The page, in React. Reads the cells with messy-sheet and shows them. |

The files hold data of other people, so the page is kept away from everything it does not need:

- It is sandboxed and has no Node. It never learns a file path: it hands over the file that was dropped, and a file
  made by a script is refused.
- Its content policy blocks all network requests, so a cell cannot be sent anywhere.
- Only spreadsheet extensions are opened, so "Open in Excel" cannot start a program.

`npm run check` runs the type check, the unit tests and the tests that drive the real app.
