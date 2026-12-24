# Frontend

The public website and the player, owner and admin panels: React 19, Vite, Tailwind CSS 4, Motion, Lenis and Three.js.

## Try it without any setup

```
npm install
npm run demo
```

Open http://localhost:5173. This starts a temporary local database with the demo content, the API and the website. Nothing touches Supabase, payments are pretend, no email is sent, and everything is thrown away when you stop it with Ctrl+C. It needs two things once: the Python packages from `requirements-dev.txt` in `.venv` (see the [backend guide](../backend/README.md)), and `npm install` in `database/tests`.

## Work on it with the real database

Start the API first (see the [backend guide](../backend/README.md)), then:

```
npm run dev
```

`/api` requests go to http://127.0.0.1:8000. Set `API_URL` to use another address. `npm run build` writes the finished site to `dist/`.

## The preview on GitHub Pages

`npm run build:preview` builds the website without a server into `dist-preview/`. `src/preview/answer.js` answers the public pages from `src/preview/data.json` and keeps accounts and booking closed. The normal build contains none of this. To refresh the sample data, start `npm run demo` and run `npm run snapshot` in a second terminal. It reads only public pages.

## Where things are

| Folder | What it holds |
| ------ | ------------- |
| `src/pages` | One file per page or group of pages |
| `src/pages/app` | The player dashboard at `/app`: feed, bookings, player card, games, friends, chat, reviews, articles, account |
| `src/pages/owner` | The turf owner's panel at `/owner`: bookings, calendar, turfs, money, tournaments, coupons, customers, ratings |
| `src/pages/admin` | The admin panel at `/admin`: overview with analytics, announcements, activity log, content, users, reports, messages |
| `src/components` | Shared parts: layout, cards, charts, dialogs, payment form, notifications, help assistant |
| `src/scene` | The 3D pitch on the home page |
| `src/lib` | API calls, login state, dates and money |
| `src/index.css` | Colours, fonts and shared styles |

## Good to know

- Chat asks the server for new messages every 3 seconds while the page is visible, and the notification count every 20 seconds. New notifications pop up and refresh the open page. Vercel functions cannot hold a connection open, so there is no live socket.
- Pointing at a link or touching it loads the next page early (`src/lib/ahead.js`), including a turf's free slots. The site's own pictures come in smaller copies for phones (`src/lib/pictures.js`); add new copies there.
- Dark and light mode: the colours are in `src/index.css`, the choice is in `src/lib/theme.js`, and the liquid that carries the page from one to the other is in `src/lib/venom.js`. In light mode the colour names keep their dark meaning, so `night` is the page and `chalk` is the text. Use `text-ink` on amber, `text-gold` for amber text, and the `night` class around text on a photo.
- People who ask their device for less motion get a still pitch and a plain list of steps. Devices without 3D support get a photo.
- The login session lives in a cookie that JavaScript cannot read. No secret belongs in this folder, because everything here is sent to the browser.
- The weather for a match comes from [Open-Meteo](https://open-meteo.com), straight from the browser. Only the coordinates of Dhaka are sent. If it does not answer, the page simply leaves the weather out.
- `src/fonts` has a tiny cut of Anek Bangla with only the letters the site uses. If you change the Bangla headline, use the full font instead.
