// Data layer behind one interface. sbBackend talks to Supabase, demoBackend (js/demo.js) has the
// same API with fake data. Screens call only these methods and never sb.from(...) directly.
// Screens of steps 4 and 5 add their own data methods in js/barista/data.js and js/guest/data.js
// (they receive the backend), so this file stays small and conflict-free.
//
// Backend API (both):
//   loadRole(user)   → { role: "barista" | "guest" | null, displayName }   (null = no profile)
//   signOut()
// sbBackend also has: sb, getSession, onAuth, signIn, sendReset, setPassword.

// Postgres errors raised by our functions carry the code in the message ("NO_PROFILE").
const must = async (p) => { const r = await p; if (r.error) throw r.error; return r.data; };

// Where the e-mail links (reset password) lead back to: this page without hash and query.
const here = () => location.origin + location.pathname;

export function sbBackend(sb) {
  return {
    demo: false,
    sb,

    async getSession() {
      const { data, error } = await sb.auth.getSession();
      if (error) throw error;
      return data.session;
    },
    onAuth(cb) { return sb.auth.onAuthStateChange(cb); },
    signIn(email, password) { return sb.auth.signInWithPassword({ email, password }); },
    sendReset(email) { return sb.auth.resetPasswordForEmail(email, { redirectTo: here() }); },
    setPassword(password) { return sb.auth.updateUser({ password }); },

    // cafe_role() is null for an account without a cafe_profiles row in the user's own household.
    async loadRole(user) {
      const role = await must(sb.rpc("cafe_role"));
      if (role !== "barista" && role !== "guest") return { role: null, displayName: "" };
      let displayName = "";
      try {
        const row = await must(sb.from("cafe_profiles").select("display_name").eq("user_id", user.id).maybeSingle());
        displayName = (row && row.display_name) || "";
      } catch (e) { console.warn("Profile name not loaded", e); } // cosmetic only
      return { role, displayName };
    },

    async signOut() {
      const { error } = await sb.auth.signOut();
      if (error) throw error;
    }
  };
}
