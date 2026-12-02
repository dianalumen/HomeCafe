// demoBackend(): the same API as sbBackend (js/backend.js) with fake data. Used by ?demo; it never
// touches Supabase and nothing is saved. Every later step extends the fake data so ?demo always
// shows the latest screens (barista data in js/barista/demo-data.js, guest in js/guest/demo-data.js).
export const DEMO_USER = { id: "demo-user", email: "demo@homecafe.test" };
export const DEMO_ROLES = ["barista", "guest"];

export function demoBackend() {
  return {
    demo: true,
    // The demo has no sign-in: the role is chosen with the switch in the banner (or ?demo&role=guest).
    async loadRole(user, role = "barista") {
      return { role, displayName: role === "guest" ? "Gość" : "Barista" };
    },
    async signOut() {}
  };
}
