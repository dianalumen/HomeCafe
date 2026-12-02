// Mini test runner shared by the test pages (Kitchen style: no dependencies, result on the page).
// Usage: const { check, truthy, done } = runner(); check("label", got, want); done();
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function runner() {
  const results = [];
  return {
    check(label, got, want) { results.push({ label, ok: eq(got, want), got, want }); },
    truthy(label, got) { results.push({ label, ok: !!got, got, want: "truthy" }); },
    done() {
      const bad = results.filter((r) => !r.ok);
      const sum = document.getElementById("sum");
      sum.textContent = bad.length ? bad.length + " of " + results.length + " FAILED" : "PASS: " + results.length + " checks";
      sum.className = bad.length ? "bad" : "ok";
      document.getElementById("out").innerHTML = results.map((r) =>
        '<li class="' + (r.ok ? "ok" : "bad") + '">' + (r.ok ? "ok " : "FAIL ") + r.label +
        (r.ok ? "" : " <code>got " + JSON.stringify(r.got) + ", want " + JSON.stringify(r.want) + "</code>") + "</li>").join("");
      window.__results = { total: results.length, failed: bad.length };
    }
  };
}
