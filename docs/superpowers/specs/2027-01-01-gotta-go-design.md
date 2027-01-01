# Gotta Go: design

**Why:** you're out, you need a bathroom, you can't find one. Open the app and it leads you to the nearest.

**Goals:** nearest bathroom and walking time on opening; one tap to be guided there; sleek, organized, fun animation.
**Non-goals:** accounts, reviews, app store release, offline maps.
**Anti-goals:** implying a place has a public restroom when we don't know; making someone in a hurry wait on an animation.

## Behavior (approved)
- Opens, finds you, shows the nearest with walking time and a big "Take me there".
- Map pins and a distance-sorted list. Public restrooms and likely spots (cafés, fast food, gas stations, libraries, malls) look clearly different; likely spots say "May need to buy something".
- Filters: free, wheelchair accessible, open now, baby changing. Unknowns are labeled, never counted as a yes.
- Guidance: arrow plus live distance countdown; one tap to Apple or Google Maps.
- Animation: pins drop, radar sweep while searching, arrow swings, confetti on arrival. Honors reduced motion.
- Web app added to the home screen. Needs location and internet.

## Approaches
- **Web app (picked):** iPhone and Android, no store or fee. Needs HTTPS hosting.
- Native app: smoother compass, but needs a Mac, $99/year for iPhone, and store review.
- Saved Google Maps search: nothing to build, but doesn't separate public from likely or guide you in one tap.

## Builder's calls
- Plain HTML/CSS/JS, no build step. MapLibre with OpenFreeMap tiles; places from OpenStreetMap through Overpass. No API keys.
- Location is rounded to about 100 m before it is sent to the place search.
- Look: mid-century bathroom. Pink tile, deep teal, butter yellow; Gabarito. A toilet roll unrolls as you get closer.
- Demo mode (`?demo`) with an invented neighborhood and a simulated walk.
