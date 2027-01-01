# MedicBot web page

The soundboard of [MedicBot](https://github.com/cankaratepe23/MedicBot) in the browser: play sounds in Discord or on your
own device, share and download them, and add new ones with a built-in audio editor.

React, TypeScript and Vite, with plain CSS. The bot has the data; this page only talks to its API.

## Work on it

    npm install
    npm run mock        # a fake API with 1,500 made-up sounds (options at the top of dev/mock-api.mjs)
    npm run dev:mock    # in a second terminal: http://127.0.0.1:3100
    npm test

With a real bot on your computer instead: run the bot in the Development environment, put a certificate for 127.0.0.1 in
`certs/localcert.pem` and `certs/localcert.key`, and use `npm run dev` (https://127.0.0.1:3000). `.env.development` has the
address of the bot.

## Where things are

| Folder | |
|---|---|
| `src/board` | The wall of sounds, search, and the menu of a sound |
| `src/add` | Adding sounds: the audio editor and many files at once. Loaded only when needed |
| `src/links` | Your share links |
| `src/ui` | Colors, buttons, dialogs and icons for all pages |
| `src/api.ts` | Every request to the bot |
| `src/session.tsx` | Who you are, your server and your points |

The page behind a share link (`/s/...`) comes from the bot itself, so that Discord and WhatsApp can show a preview.

## Put it online

    ./deploy.ps1
