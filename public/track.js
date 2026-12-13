/* Marketing AI visitor tracker. No cookies, no IP address, no personal data.
 * Sends pageviews, clicks and time on page to the owner's own server. */
(function () {
  var script = document.currentScript;
  if (!script) return;

  var key = script.getAttribute("data-key") || "";
  var base = "";
  try {
    var src = new URL(script.src, window.location.href);
    if (!key) key = src.searchParams.get("k") || "";
    base = new URL("/api/site/collect", src).toString();
  } catch (e) {
    return;
  }
  if (!key || !base) return;

  function store(area, name) {
    try {
      var value = window[area].getItem(name);
      if (value) return value;
      value = Math.random().toString(36).slice(2) + Date.now().toString(36);
      window[area].setItem(name, value);
      return value;
    } catch (e) {
      return Math.random().toString(36).slice(2);
    }
  }

  var visitor = store("localStorage", "mai_visitor");
  var session = store("sessionStorage", "mai_session");
  var started = Date.now();
  var left = false;

  function zone() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch (e) {
      return "";
    }
  }

  function path() {
    return window.location.pathname + window.location.search;
  }

  function send(payload) {
    payload.key = key;
    payload.visitor = visitor;
    payload.session = session;
    payload.zone = zone();
    payload.width = window.innerWidth || 0;
    var body = JSON.stringify(payload);
    try {
      if (navigator.sendBeacon) {
        var blob = new Blob([body], { type: "text/plain;charset=UTF-8" });
        if (navigator.sendBeacon(base, blob)) return;
      }
    } catch (e) {
      /* fall through to fetch */
    }
    try {
      fetch(base, { method: "POST", body: body, keepalive: true, mode: "cors" });
    } catch (e) {
      /* a blocked request must not break the page */
    }
  }

  function view() {
    started = Date.now();
    send({
      kind: "pageview",
      path: window.location.pathname + window.location.search,
      title: document.title || "",
      referrer: document.referrer || "",
    });
  }

  function leave() {
    if (left) return;
    left = true;
    send({
      kind: "leave",
      path: window.location.pathname + window.location.search,
      title: document.title || "",
      seconds: Math.round((Date.now() - started) / 1000),
    });
  }

  document.addEventListener("click", function (event) {
    var node = event.target;
    var target = null;
    while (node && node !== document.documentElement) {
      if (node.nodeType === 1 && (node.tagName === "A" || node.tagName === "BUTTON" || node.hasAttribute("data-track"))) {
        target = node;
        break;
      }
      node = node.parentNode;
    }
    if (!target) return;
    var label = target.getAttribute("data-track") || (target.innerText || target.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!label) label = target.getAttribute("href") || target.tagName.toLowerCase();
    send({ kind: "click", path: path(), title: document.title || "", label: label });
  }, true);

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") leave();
    else {
      left = false;
      started = Date.now();
    }
  });
  window.addEventListener("pagehide", leave);

  // Single-page apps change the address without a full load. Report each new view.
  function hook(history) {
    if (!history) return;
    ["pushState", "replaceState"].forEach(function (name) {
      var original = history[name];
      if (typeof original !== "function") return;
      history[name] = function () {
        leave();
        var result = original.apply(this, arguments);
        window.setTimeout(function () {
          left = false;
          view();
        }, 60);
        return result;
      };
    });
  }
  hook(window.history);

  window.addEventListener("popstate", function () {
    leave();
    window.setTimeout(function () {
      left = false;
      view();
    }, 60);
  });

  if (document.readyState === "complete") view();
  else window.addEventListener("load", view);
})();
