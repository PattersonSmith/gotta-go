# More bathrooms, and six features

**Why:** the user knows many bathrooms the app doesn't show. Approved: widen the search and add all six ideas.

- **Search:** more kinds of places (restaurants, bars, groceries, big stores, hotels, hospitals, museums, cinemas, theaters, rest areas) and wider rings until there are enough. Public restrooms are never pushed out of the list by closer cafés.
- **1 Add a bathroom**, **2 Hide**, **3 Favorites**, **5 Notes/door codes:** kept on the phone only (`js/store.js`).
- **4 Emergency:** one big button starts directions to the nearest at once, with "Next nearest".
- **6 Ratings:** how clean, 1 to 5. Shared through Firestore with anonymous sign-in, one rating per person per place, enforced by `firestore.rules`. Until `js/config.js` is filled in, ratings stay on the phone and the app says so.

Approaches for ratings: Firestore (picked: free tier, callable from a static site, no server to run); Supabase (free projects pause when idle); own server (cost and upkeep).
