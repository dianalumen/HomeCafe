// Shared app state. One object; modules read and write it directly.
export const state = {
  demo: false,
  user: null,    // { id, email }
  role: null,    // "barista" | "guest" (from cafe_role()); null until known
  profile: null, // { displayName } from cafe_profiles, best effort
  online: navigator.onLine
};
