/**
 * The station slug: one definition, shared by the server and the client.
 *
 * The server keys its station Map by `slugify(userSuppliedName)`, and the
 * client puts that same slug in the address bar (`/s/<slug>`). Deriving both
 * from this one function is what makes a URL like `/s/bhai-ka-garage` resolve
 * to the station someone created as "Bhai Ka Garage 🔧" — no percent-encoding
 * in the URL, and no second, drifting notion of what a station's id is.
 */

/** "Night Bus to Chandigarh ✨" → "night-bus-to-chandigarh" */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}
