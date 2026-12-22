# Messy Sheet for Windows

Drop an Excel or CSV file that a client sent. The app finds the columns, marks every cell that could be read
wrongly, shows what the file would change in your database, and writes only after you say yes. It is built on the
[messy-sheet](https://www.npmjs.com/package/messy-sheet) package.

**[Download the installer](https://github.com/Ereklebazanovi/messy-sheet/releases/latest)**. It needs no
administrator and updates itself. It is not signed with a paid certificate, so Windows warns about an unknown
publisher: choose "More info", then "Run anyway".

![A price list with six marked cells and the list of problems next to it](docs/screenshot.png)

- **Fix the file where it lives.** Open it in Excel, correct a cell, save. The app sees the change and the problem
  disappears from the list.
- **Correct a column once.** Say that "Boxes" means stock, and the next file with "Boxes" is understood.
- **Nothing is guessed or lost silently.** "1,200" is a question, not a number. After saving, the app says how many
  rows were left out.
- **Save in the shape of a template.** Choose the template of your shop or your accountant once. Every clean file gets
  its columns, titles and order.
- **See the changes first.** Compare with an older file or with a Firestore collection: which rows are new, and which
  value replaces which.

![Changes against a Firestore collection: one changed, two new, and one that needs a person](docs/changes.png)

## Writing to Firestore

1. Create a service account key in the Firebase console and choose it in the app. The app encrypts it for your
   Windows user, and the downloaded file can be deleted.
2. Name the collection. The name of each field in "Columns" is its name in the database.
3. Look at the changes and press "Write".

Every write follows the same rules:

- A copy of the whole collection is saved to `Documents\Messy Sheet backups` and read back. No copy, no write.
- If anybody changed the collection after the comparison, nothing is written and you see the new comparison.
- Up to 400 records are written together, all of them or none.
- Only the fields that differ are sent. An empty cell never erases a value, and nothing is ever deleted.
- A record is left alone if two records have its code, or if the database holds another type, such as text instead of
  a number.

## How it is built

| Part | What it does |
| --- | --- |
| [src/main](src/main) | The window, the files, the key and the database. The only part with access to any of them. |
| [src/preload](src/preload) | The calls that the page is allowed to make |
| [src/renderer](src/renderer) | The page, in React. Reads the cells and plans the changes with messy-sheet. |

The files hold data of other people, so the page is kept away from everything it does not need:

- It is sandboxed and has no Node. A file made by a script is refused, only one that the user dropped or chose is read.
- Its content policy blocks all network requests, so a cell cannot be sent anywhere.
- It never sees the key. The question "Write?" is asked by the main process, so the page cannot write alone.
- Only spreadsheet extensions are opened, so "Open in Excel" cannot start a program.

Firestore is used through its REST API. Three requests are needed (sign in, list, commit), and the official library
would add more code than the rest of the app.

## Development

Node 22.12 or newer. The database tests use the Firestore emulator, which needs Java 21.

```sh
npm ci
npm start
npx firebase-tools setup:emulators:firestore # once
npm run check
```

`npm run check` runs the type check, the unit tests, the tests against the emulator and the tests that drive the real
app. To release, change the version in `package.json` and push the tag `desktop-v` with that version. GitHub builds the
installer, installs it, checks that it starts, and only then publishes it.
