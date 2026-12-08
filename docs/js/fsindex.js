// Index der Formelsammlung (öffentlich, docs/data/formelsammlung/index.json), einmal geladen und geteilt.
let loading = null;

export function loadFormelIndex() {
  loading ??= fetch('data/formelsammlung/index.json', { cache: 'no-cache' }).then((r) => {
    if (!r.ok) throw new Error(`Formelsammlung: HTTP ${r.status}`);
    return r.json();
  });
  return loading;
}
