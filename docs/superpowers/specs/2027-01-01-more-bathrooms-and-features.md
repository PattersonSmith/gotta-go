# More bathrooms, and six features

**Why:** the user knows many bathrooms the app doesn't show. Approved: widen the search and add all six ideas.

- **Search:** more kinds of places (restaurants, bars, groceries, big stores, hotels, hospitals, museums, cinemas, theaters, rest areas) and wider rings until there are enough. Public restrooms are never pushed out of the list by closer cafés.
- **1 Add a bathroom**, **2 Hide**, **3 Favorites**, **5 Notes/door codes:** kept on the phone only (`js/store.js`).
- **4 Emergency:** one big button starts directions to the nearest at once, with "Next nearest".
- **6 Ratings:** how clean, 1 to 5. Shared through Supabase, one rating per phone per place, enforced by `supabase/migrations`. If `js/config.js` is null, ratings stay on the phone and the app says so.

Approaches for ratings: Supabase (picked: Claude could set it up through its connector; free projects pause when idle); Firestore (no pausing, but needed manual console setup); own server (cost and upkeep).
