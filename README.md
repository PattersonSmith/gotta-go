# Gotta Go

Find the nearest bathroom and get led straight to it. A web app you add to your phone's home screen.

## Put it on your phone

It has to be served over HTTPS, because phones only share location with secure sites. Any static host works; there is no build step.

With GitHub Pages: push this folder to a repository, then Settings > Pages > Deploy from a branch > `main`, `/ (root)`. Open the address it gives you on your phone:

- **iPhone (Safari):** Share > Add to Home Screen
- **Android (Chrome):** menu > Add to Home screen

## Try it on a computer

```bash
npm start
```

Then open http://localhost:8080, or http://localhost:8080/?demo for a made-up neighborhood with a simulated walk.

## Tests

```bash
npm test
```

```bash
npm run test:browser
```

The browser test needs Playwright.

## Where things come from

Places: OpenStreetMap through the Overpass API. Map: OpenFreeMap. Neither needs a key. The app reads nearby places from the map data first, then asks Overpass once for hours, prices and access. Overpass runs on free shared servers that are sometimes busy; if it doesn't answer, the places still show. Your location is rounded to about 100 m before the place search; the map service sees which map area you load. Missing a bathroom? Add it at openstreetmap.org and it will appear in the app.

After changing any file, raise the version in `sw.js`, or phones will keep the old one. An update shows the second time the app is opened.

Favorites, hidden places, notes and bathrooms you add are saved only on your phone.

## Shared ratings

Cleanliness ratings are kept in a Supabase project, set in `js/config.js`. Nobody signs in. Each phone makes up a random secret, and the database stores only a scrambled copy of it, to allow one rating per phone per place. The key in `js/config.js` is meant to be public: all it can do is read averages and add a rating. `supabase/migrations` has the setup.

Free Supabase projects pause after about a week without use. If ratings stop appearing, restore the project at https://supabase.com/dashboard. The rest of the app keeps working meanwhile.
