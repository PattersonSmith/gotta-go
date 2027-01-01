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

Places: OpenStreetMap through the Overpass API. Map: OpenFreeMap. Neither needs a key. Overpass runs on free shared servers that are sometimes busy, so after 2.5 seconds the app shows the places already in the map tiles, then fills in hours, prices and access when the search answers. Your location is rounded to about 100 m before the place search; the map service sees which map area you load. Missing a bathroom? Add it at openstreetmap.org and it will appear in the app.

After changing files, raise the version in `sw.js` so phones pick up the whole update at once.
