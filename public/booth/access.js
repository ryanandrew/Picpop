// Fragments stay out of HTTP requests, access logs, and Referer headers.
// Remove the key from the address bar before doing any asynchronous work.
// A second scan in the same tab can be a fragment-only navigation.
addEventListener("hashchange", () => {
  if (location.hash) location.reload();
});

export async function openSession(role) {
  const fragment = location.hash.slice(1);
  const headers = {};
  if (fragment) {
    history.replaceState(null, "", location.pathname);
    if (!/^[A-Za-z0-9_-]{43}$/.test(fragment)) return null;
    headers.Authorization = "Bearer " + fragment;
  }
  const response = await fetch("api/" + role, { method: "POST", headers });
  if (response.status === 403) return null;
  if (!response.ok) throw new Error("Connection unavailable");
  return response.json();
}
