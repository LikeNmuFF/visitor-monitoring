const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");

function snapshot(epoch, views, active, ids) {
  return {
    active_site_id: "site-1",
    sites: [{
      id: "site-1", name: "Example", status: "connected",
      last_updated_epoch_ms: epoch,
      stats: {
        today_views: views, active_visitors: active,
        recent_visits: ids.map((id) => ({ id, path: id === "c" ? "/pricing" : "/" })),
      },
    }],
  };
}

test("Launch Watch counts only new polls and visit IDs, then freezes its recap", async () => {
  const elements = new Map();
  const handlers = new Map();
  const stored = new Map();
  let onUpdate;
  let copied;
  const element = (id) => {
    if (!elements.has(id)) {
      const classes = new Set();
      elements.set(id, {
        textContent: "", disabled: false, title: "",
        classList: {
          add: (name) => classes.add(name),
          remove: (name) => classes.delete(name),
          toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
          contains: (name) => classes.has(name),
        },
        addEventListener: (name, callback) => handlers.set(`${id}:${name}`, callback),
      });
    }
    return elements.get(id);
  };
  const context = {
    document: {
      getElementById: element,
      addEventListener: (name, callback) => handlers.set(name, callback),
    },
    window: { __TAURI__: {
      event: { listen: (_name, callback) => { onUpdate = callback; } },
      core: { invoke: async () => snapshot(1000, 10, 2, ["a"]) },
    } },
    localStorage: {
      getItem: (key) => stored.get(key) || null,
      setItem: (key, value) => stored.set(key, value),
      removeItem: (key) => stored.delete(key),
    },
    navigator: { clipboard: { writeText: async (text) => { copied = text; } } },
    setInterval: () => {}, setTimeout: () => {},
  };
  vm.runInNewContext(fs.readFileSync("ui/launch-watch.js", "utf8"), context);
  handlers.get("DOMContentLoaded")();
  await new Promise(setImmediate);
  assert.equal(element("launch-watch-primary").disabled, false);

  handlers.get("launch-watch-primary:click")();
  onUpdate({ payload: snapshot(2000, 15, 4, ["b", "a"]) });
  onUpdate({ payload: snapshot(2000, 15, 4, ["b", "a"]) });
  assert.equal(element("launch-watch-views").textContent, "5");
  assert.equal(element("launch-watch-events").textContent, "1");
  assert.equal(element("launch-watch-peak").textContent, "4");

  onUpdate({ payload: snapshot(3000, 2, 3, ["c", "b"]) });
  assert.equal(element("launch-watch-views").textContent, "7");
  assert.equal(element("launch-watch-events").textContent, "2");
  assert.equal(element("launch-watch-page").textContent, "/");

  handlers.get("launch-watch-primary:click")();
  onUpdate({ payload: snapshot(4000, 9, 10, ["d", "c"]) });
  assert.equal(element("launch-watch-views").textContent, "7");
  await handlers.get("launch-watch-copy:click")();
  assert.match(copied, /Views since start: 7/);
  assert.match(copied, /New events caught: 2/);
});
