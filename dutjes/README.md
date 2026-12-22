# Dutjes

Slaaptracker voor een baby: samen starten en stoppen, voorspelling op basis van wakkertijden, dagen overslaan.
Dit staat los van de Statusvoer-website. Zet nooit gegevens of exports van de baby in deze (openbare) repo.

- `public/logic.js`: leeftijdstabel, voorspelling, statistiek en CSV-import, zonder scherm of opslag
- `public/store.js`: opslag; nu de gedeelde database van de Claude-testversie, en lokaal in de browser op localhost
- `public/app.js`, `index.html`, `style.css`: het scherm

Testen: `node --test test/*.test.js`, `node test/ui.js [map voor schermafbeeldingen]` en `node test/claude-store.js` (de laatste twee hebben Playwright nodig).

## Volgende stap: eigen adres
Cloudflare Worker met D1-database (derde opslag in `store.js`), webmanifest en service worker voor het beginscherm, en een
cron die elke minuut kijkt of er een pushmelding moet worden verstuurd. Op iPhone werken webmeldingen alleen als de app op het beginscherm staat.
