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

Ratings stay on each phone until you connect a free Firebase project:

1. At https://console.firebase.google.com create a project. Analytics can be off.
2. **Firestore Database > Create database**, in production mode. Open its **Rules** tab, paste in `firestore.rules`, and publish.
3. **Authentication > Sign-in method**: turn on **Anonymous**.
4. **Project settings > General > Your apps**: add a web app. Put its `projectId` and `apiKey` in `js/config.js`.

The web API key is meant to be public; the rules are what protect the data. To test the rules on a computer with Java:

```bash
npx firebase-tools emulators:exec --only firestore --project demo-gotta-go "node tests/ratings-db.mjs"
```
