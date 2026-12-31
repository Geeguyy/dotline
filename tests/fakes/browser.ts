// One tab of a pretend browser that runs the real pages of setup and sign-in against a real test app (tests/setupPage.test.ts). It draws nothing: layout and styles are only seen in a real Chrome.
const g = globalThis as any, realFetch = globalThis.fetch, timers = { setTimeout: globalThis.setTimeout };

class Node extends EventTarget {}
class Text extends Node { parent: El | null = null; textContent: string; constructor(text: string) { super(); this.textContent = text; } remove() { this.parent?.drop(this); } }
export class El extends Node {
  tagName: string; parent: El | null = null; kids: (El | Text)[] = []; attrs: Record<string, string> = {}; style: any = { setProperty() {}, removeProperty() {} }; dataset: any; tabIndex = -1; value = ''; disabled = false; checked = false; open = false;
  offsetHeight = 0; offsetWidth = 0; clientHeight = 0; clientWidth = 0; scrollHeight = 0; scrollTop = 0; scrollLeft = 0; offsetParent = null;
  constructor(tag: string) {
    super();
    this.tagName = tag.toUpperCase();
    const key = (k: string) => `data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
    this.dataset = new Proxy({}, { get: (_, k) => this.attrs[key(String(k))], set: (_, k, v) => { this.attrs[key(String(k))] = String(v); return true; } });
  }
  get id() { return this.attrs.id ?? ''; } set id(v) { this.attrs.id = v; }
  get href() { return this.attrs.href ?? ''; } set href(v) { this.attrs.href = v; if (/\.css/.test(v)) setTimeout(() => (this as any).onload?.()); }
  get className() { return this.attrs.class ?? ''; } set className(v) { this.attrs.class = v; }
  get hidden() { return 'hidden' in this.attrs; } set hidden(v) { if (v) this.attrs.hidden = ''; else delete this.attrs.hidden; }
  get classList() {
    const all = () => this.className.split(/\s+/).filter(Boolean), put = (list: string[]) => { this.className = [...new Set(list)].join(' '); };
    const self = { contains: (c: string) => all().includes(c), add: (...c: string[]) => put([...all(), ...c]), remove: (...c: string[]) => put(all().filter((x) => !c.includes(x))), toggle: (c: string, on = !all().includes(c)) => { if (on) self.add(c); else self.remove(c); return on; } };
    return self;
  }
  setAttribute(k: string, v: unknown) { this.attrs[k] = String(v); if (k === 'value') this.value = String(v); if (['disabled', 'checked', 'open'].includes(k)) (this as any)[k] = true; }
  getAttribute(k: string) { return this.attrs[k] ?? null; }
  hasAttribute(k: string) { return k in this.attrs; }
  removeAttribute(k: string) { delete this.attrs[k]; if (['disabled', 'checked', 'open'].includes(k)) (this as any)[k] = false; }
  take(list: any[]) { return list.map((x) => { const n: El | Text = x instanceof El || x instanceof Text ? x : new Text(String(x)); n.parent?.drop(n); n.parent = this; return n; }); }
  drop(n: El | Text) { this.kids = this.kids.filter((x) => x !== n); n.parent = null; }
  append(...list: any[]) { const nodes = this.take(list); this.kids.push(...nodes); if (this.tagName === 'SELECT') this.value = (nodes.find((n) => n instanceof El && 'selected' in n.attrs) as El | undefined)?.value ?? this.value; } // a list stands on the choice that is marked
  appendChild(n: any) { this.append(n); return n; }
  prepend(...list: any[]) { const nodes = this.take(list); this.kids.unshift(...nodes); }
  replaceChildren(...list: any[]) { for (const k of this.kids) k.parent = null; this.kids = []; this.append(...list); }
  beside(list: any[], after: number) { const p = this.parent!; const nodes = p.take(list); p.kids.splice(p.kids.indexOf(this) + after, 0, ...nodes); }
  before(...list: any[]) { this.beside(list, 0); }
  after(...list: any[]) { this.beside(list, 1); }
  replaceWith(...list: any[]) { this.before(...list); this.remove(); }
  remove() { this.parent?.drop(this); }
  get parentNode() { return this.parent; } get parentElement() { return this.parent; }
  get children() { return this.kids.filter((k) => k instanceof El) as El[]; }
  get childNodes() { return this.kids; } get firstChild() { return this.kids[0] ?? null; } get firstElementChild() { return this.children[0] ?? null; } get lastElementChild() { return this.children.at(-1) ?? null; } get options() { return this.children; }
  get textContent(): string { return this.kids.map((k) => k.textContent).join(''); } set textContent(v: string) { this.replaceChildren(...(v ? [v] : [])); }
  get innerText() { return this.textContent; }
  get isConnected(): boolean { return this === g.document.documentElement || Boolean(this.parent?.isConnected); }
  contains(n: any) { for (let x = n; x; x = x.parent) if (x === this) return true; return false; }
  all(): El[] { return this.children.flatMap((k) => [k, ...k.all()]); }
  matches(selector: string) { return selector.split(',').some((one) => fitsPath(this, one.trim().split(/\s+/).filter((x) => x !== '>'))); }
  closest(selector: string) { for (let x: El | null = this; x; x = x.parent) if (x.matches(selector)) return x; return null; }
  querySelectorAll(selector: string) { return this.all().filter((x) => x.matches(selector)); }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
  focus() { g.document.activeElement = this; }
  select() {} scrollIntoView() {} scrollTo() {} animate() { return { finished: Promise.resolve(), cancel() {} }; } setPointerCapture() {} getContext() { return { measureText: (t: string) => ({ width: t.length * 7 }) }; }
  showModal() { this.setAttribute('open', ''); }
  close() { if (!this.open) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); }
  getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  click() { if (this.disabled) return; this.dispatchEvent(new Event('click', { cancelable: true })); if (this.tagName === 'BUTTON' && this.attrs.type === 'submit') this.closest('form')?.dispatchEvent(new Event('submit', { cancelable: true })); }
}
const PARTS = /:not\(([^)]*)\)|:is\(([^)]*)\)|:(\w[\w-]*)|\[([\w-]+)(?:([\^*]?)="([^"]*)")?\]|#([\w-]+)|\.([\w-]+)|(\w+)/g;
const fitsOne = (el: El, one: string): boolean => [...one.matchAll(PARTS)].every(([, not, is, state, attr, how, value, id, cls, tag]) => {
  if (not) return !fitsOne(el, not);
  if (is) return is.split(',').some((x) => fitsOne(el, x.trim()));
  if (state) return Boolean((el as any)[state]);
  if (attr) { const has = el.getAttribute(attr); return has !== null && (value === undefined || (how === '^' ? has.startsWith(value) : how === '*' ? has.includes(value) : has === value)); }
  return id ? el.id === id : cls ? el.classList.contains(cls) : el.tagName === tag.toUpperCase();
});
function fitsPath(el: El, path: string[]): boolean {
  if (!fitsOne(el, path.at(-1)!)) return false;
  if (path.length === 1) return true;
  for (let up = el.parent; up; up = up.parent) if (fitsPath(up, path.slice(0, -1))) return true;
  return false;
}

/** an empty page: <html> with <head> and <body> */
function documentOf() {
  const root = new El('html'), head = new El('head'), body = new El('body'); root.append(head, body);
  return Object.assign(new EventTarget(), { documentElement: root, body, head, activeElement: body, title: 'dotline', hidden: false, visibilityState: 'visible', createElement: (t: string) => new El(t), createElementNS: (_: string, t: string) => new El(t),
    getElementById: (id: string) => root.all().find((x) => x.id === id) ?? null, querySelector: (s: string) => root.querySelector(s), querySelectorAll: (s: string) => root.querySelectorAll(s) });
}
const store = () => { const kept = new Map<string, string>(); return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, String(v)), removeItem: (k: string) => void kept.delete(k), clear: () => kept.clear() }; };

const wait = (ms: number) => new Promise((r) => timers.setTimeout(r, ms));

/** a browser with one tab, on the test app at this address */
export function openBrowser(url: string) {
  let cookie = '', going = 0;
  /** a question of nobody's page, with the cookie of this browser */
  const ask = async (p: string, o: any = {}) => {
    const r = await realFetch(url + p, { ...o, headers: { ...o.headers, ...(cookie ? { cookie } : {}) } }), set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return r;
  };
  const windows = new EventTarget(), names = ['document', 'window', 'location', 'localStorage', 'sessionStorage', 'fetch', 'Node', 'MutationObserver', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'matchMedia', 'getComputedStyle', 'CSS', 'ResizeObserver'];
  const was = Object.fromEntries(names.map((n) => [n, g[n]]));
  Object.assign(g, { window: g, document: documentOf(), localStorage: store(), sessionStorage: store(), Node,
    MutationObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} disconnect() {} }, matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: () => ({ getPropertyValue: () => '' }), CSS: { escape: (x: string) => x },
    addEventListener: (name: string, f: any) => windows.addEventListener(name, f), removeEventListener: (name: string, f: any) => windows.removeEventListener(name, f), dispatchEvent: (e: Event) => windows.dispatchEvent(e),
    fetch: async (p: string, o: any = {}) => { going += 1; return ask(p, o).finally(() => { going -= 1; }); } });
  return {
    ask,
    /** until nothing the page asked is on its way */
    async calm() { for (let quiet = 0; quiet < 4;) { await wait(5); quiet = going ? 0 : quiet + 1; } },
    close() { Object.assign(g, was); },
  };
}
