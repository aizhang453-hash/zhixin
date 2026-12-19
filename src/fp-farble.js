// 防指纹 (照 Brave 的「掺杂音」, 不改内核) 的本体。
// 主程序读这个函数的源代码, 交给网页 (fp-preload.js) 和 service worker (fp-sw-preload.js) 在它们自己的程序跑以前放进去;
// 网页临时做出来的后台小程序 (blob:、data: 网址的 worker) 开的时候也塞进去 (别家网站嵌进来的跟踪脚本只能这样开)。
// 所以这个函数不能用外面的变量, 网页、worker 里都要能跑 (没有 window、document 的地方跳过)。
//
// 网站读画布、WebGL、声音这些数据时掺一点点杂音 (看不出、听不出), CPU 核数报 2 到真的之间, 内存报 4 到真的之间;
// 语言只给第一个、设备列表换顺序、不给 WebGPU 的显卡名字、朗读的声音多一个假的 (这几样照 Brave 平常那档);
// 每个网站不一样、每次打开程序不一样、平常和无痕和 Tor 窗口也不一样 → 网站没法靠这些数据跨网站认出你。
// 另外 (不算防指纹, 顺便放在这里): 别的网站来的脚本写的 Cookie 最多留 7 天。
// Tor 窗口是最严的一档 (cfg.mode 'strict'): 再报假的核数、内存、屏幕大小 (网页问屏幕的媒体查询也改)、不给显卡名字、电池。
// 管不着的: 网站自己的后台小程序 (普通网址的 worker)、用字体量宽度认电脑、只写在样式 (CSS) 里的屏幕判断、懂行的网站能看出被动过手脚。
// G: 在哪个窗口 (或 worker) 里换; 网页抢先拿空白小框里的东西时, 也在那个小框里换一遍 (shared 是同一套「哪些是换过的」记录)。
function farble(cfg, src, G = globalThis, shared = null) {
  const strict = cfg.mode === 'strict';
  const seed = cfg.seed >>> 0;
  const has = (name) => typeof G[name] === 'function';
  // 同一个网站、同一个位置, 这次打开程序里得到一样的杂音 (网站读两次结果一样, 不会坏)
  const h = (n) => {
    let x = (n ^ seed) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
    return (x ^ (x >>> 16)) >>> 0;
  };
  // 换掉的函数包一层 Proxy: 名字、参数个数照旧; 记下原来的, toString 打出来跟原来一模一样 (不然少了名字, 一看就知道换过)
  const originals = shared || new WeakMap();
  const proxy = (fn, handler) => {
    const p = new Proxy(fn, handler);
    originals.set(p, fn);
    return p;
  };
  const wrap = (obj, name, fn) => {
    const d = obj && Object.getOwnPropertyDescriptor(obj, name);
    if (!d || typeof d.value !== 'function') return;
    Object.defineProperty(obj, name, { ...d, value: proxy(d.value, { apply: (t, self, args) => fn(t, self, args) }) });
  };
  const getter = (obj, name, fn) => {
    const d = obj && Object.getOwnPropertyDescriptor(obj, name);
    if (!d || !d.get) return;
    Object.defineProperty(obj, name, { ...d, get: proxy(d.get, { apply: (t, self, args) => fn(Reflect.apply(t, self, args), self) }) });
  };
  if (G.Function) wrap(G.Function.prototype, 'toString', (t, self, args) => Reflect.apply(t, originals.get(self) || self, args));

  // ---- 画布: 大约每 32 个像素挑一个, R、G、B 里的一个最低位翻一下 ----
  const noisePixels = (data) => {
    const n = data.length >>> 2;
    for (let p = h(0) % 32; p < n; p += 1 + (h(p) % 63)) {
      const c = h(p ^ 0x5bd1e995) % 3;
      data[p * 4 + c] ^= 1;
    }
  };
  const C2D = has('CanvasRenderingContext2D') ? G.CanvasRenderingContext2D.prototype : null;
  const O2D = has('OffscreenCanvasRenderingContext2D') ? G.OffscreenCanvasRenderingContext2D.prototype : null;
  const rawGetImageData = C2D && C2D.getImageData;
  const rawOffGetImageData = O2D && O2D.getImageData;
  const rawGetContext = has('HTMLCanvasElement') ? G.HTMLCanvasElement.prototype.getContext : null;
  const rawOffGetContext = has('OffscreenCanvas') ? G.OffscreenCanvas.prototype.getContext : null;
  // 读整张画布前: 画到一张一样大的新画布上, 掺好杂音再读 (原来那张不动)
  const noisyCopy = (from) => {
    try {
      const w = from.width;
      const ht = from.height;
      if (!w || !ht || w * ht > 16e6) return null;
      let c;
      let x;
      let img;
      if (rawGetContext && Object.prototype.toString.call(from) === '[object HTMLCanvasElement]') { // 别的小框里做的画布也算
        c = G.document.createElement('canvas');
        c.width = w;
        c.height = ht;
        x = rawGetContext.call(c, '2d');
        x.drawImage(from, 0, 0);
        img = rawGetImageData.call(x, 0, 0, w, ht);
      } else {
        c = new G.OffscreenCanvas(w, ht);
        x = rawOffGetContext.call(c, '2d');
        x.drawImage(from, 0, 0);
        img = rawOffGetImageData.call(x, 0, 0, w, ht);
      }
      noisePixels(img.data);
      x.putImageData(img, 0, 0);
      return c;
    } catch {
      return null; // 画布上有别的网站的图 (读不了) 等等: 照原样
    }
  };
  const noiseImg = (t, self, args) => {
    const img = Reflect.apply(t, self, args);
    noisePixels(img.data);
    return img;
  };
  const viaCopy = (t, self, args) => Reflect.apply(t, noisyCopy(self) || self, args);
  if (C2D) wrap(C2D, 'getImageData', noiseImg);
  if (O2D) wrap(O2D, 'getImageData', noiseImg);
  if (rawGetContext) {
    wrap(G.HTMLCanvasElement.prototype, 'toDataURL', viaCopy);
    wrap(G.HTMLCanvasElement.prototype, 'toBlob', viaCopy);
  }
  if (rawOffGetContext) wrap(G.OffscreenCanvas.prototype, 'convertToBlob', viaCopy);

  // ---- WebGL: 读出来的像素也掺; 最严那档不给显卡名字 ----
  for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    if (!has(name)) continue;
    const P = G[name].prototype;
    wrap(P, 'readPixels', (t, self, args) => {
      const r = Reflect.apply(t, self, args);
      const out = args[6];
      if (/^\[object Uint8(Clamped)?Array\]$/.test(Object.prototype.toString.call(out))) noisePixels(out);
      return r;
    });
    if (strict) {
      wrap(P, 'getExtension', (t, self, args) => (String(args[0]).toLowerCase() === 'webgl_debug_renderer_info' ? null : Reflect.apply(t, self, args)));
      wrap(P, 'getSupportedExtensions', (t, self, args) => {
        const list = Reflect.apply(t, self, args);
        return list && list.filter((e) => e !== 'WEBGL_debug_renderer_info');
      });
      wrap(P, 'getParameter', (t, self, args) => (args[0] === 0x9245 || args[0] === 0x9246 ? null : Reflect.apply(t, self, args)));
    }
  }

  // ---- 声音: 读出来的数据整体乘一个很接近 1 的数 (每个网站不一样); 同一块数据只乘一次 ----
  const fudge = 1 - ((h(1) % 1000) + 1) * 1e-7;
  const scaled = new WeakSet();
  const scaleInto = (a) => {
    if (a) for (let i = 0; i < a.length; i++) a[i] *= fudge;
  };
  if (has('AudioBuffer')) {
    wrap(G.AudioBuffer.prototype, 'getChannelData', (t, self, args) => {
      const arr = Reflect.apply(t, self, args);
      if (arr && !scaled.has(arr)) {
        scaleInto(arr);
        scaled.add(arr);
      }
      return arr;
    });
    wrap(G.AudioBuffer.prototype, 'copyFromChannel', (t, self, args) => {
      const r = Reflect.apply(t, self, args);
      scaleInto(args[0]);
      return r;
    });
  }
  if (has('AnalyserNode')) {
    for (const name of ['getFloatFrequencyData', 'getFloatTimeDomainData']) wrap(G.AnalyserNode.prototype, name, (t, self, args) => {
      const r = Reflect.apply(t, self, args);
      scaleInto(args[0]);
      return r;
    });
  }

  // ---- CPU 核数: 平常报 2 到真的之间 (每个网站不一样); 最严那档一律 2、内存 8 ----
  const Nav = has('Navigator') ? G.Navigator.prototype : has('WorkerNavigator') ? G.WorkerNavigator.prototype : null;
  getter(Nav, 'hardwareConcurrency', (real) => {
    if (strict || !(real > 2)) return 2;
    return 2 + (h(3) % (real - 1));
  });
  // 内存: 平常报 4 到真的之间 (照 Brave: 只在 2、4、8、16、32 里挑); 最严那档一律 8
  getter(Nav, 'deviceMemory', (real) => {
    if (strict) return 8;
    const valid = [2, 4, 8, 16, 32];
    let top = valid.indexOf(real);
    if (top < 0) top = valid.length - 1;
    if (top <= 1) return 4;
    return valid[1 + (h(5) % top)];
  });

  // ---- 语言: 只告诉网站第一个 (跟请求里的 Accept-Language 一样), 电脑上还设了哪些语言不告诉 (照 Brave) ----
  let langs = null;
  getter(Nav, 'languages', (real) => {
    if (!langs && real && real.length) langs = Object.freeze([real[0]]);
    return langs || real;
  });

  // ---- 设备列表 (摄像头、麦克风、喇叭): 每个网站排的顺序不一样 (照 Brave) ----
  if (has('MediaDevices')) {
    wrap(G.MediaDevices.prototype, 'enumerateDevices', (t, self, args) => Reflect.apply(t, self, args).then((list) => {
      const a = [...list];
      for (let i = a.length - 1; i > 0; i--) {
        const j = h(0x6d2b + i) % (i + 1);
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    }));
  }

  // ---- 显卡 (WebGPU): 不告诉网站是哪家、哪一款 (照 Brave) ----
  if (has('GPUAdapterInfo')) {
    for (const name of ['vendor', 'architecture', 'device', 'description']) getter(G.GPUAdapterInfo.prototype, name, () => '');
  }

  // ---- 朗读的声音: 真的那些后面多一个假的 (名字每个网站不一样; 照 Brave), 用它朗读就用默认的声音念 ----
  if (has('SpeechSynthesis') && has('SpeechSynthesisVoice')) {
    const VP = G.SpeechSynthesisVoice.prototype;
    const fakes = new WeakMap(); // 假的声音 -> { 名字这些, 照着哪个真的 }
    let fake = null;
    const NAMES = ['Hubert', 'Vernon', 'Rudolph', 'Clayton', 'Irving', 'Wilson', 'Alva', 'Harley', 'Beauregard', 'Cleveland', 'Cecil', 'Reuben', 'Sylvester', 'Jasper'];
    for (const name of ['name', 'voiceURI', 'lang', 'localService', 'default']) {
      const d = Object.getOwnPropertyDescriptor(VP, name);
      if (d && d.get) {
        Object.defineProperty(VP, name, { ...d, get: proxy(d.get, { apply: (t, self, args) => (fakes.has(self) ? fakes.get(self)[name] : Reflect.apply(t, self, args)) }) });
      }
    }
    wrap(G.SpeechSynthesis.prototype, 'getVoices', (t, self, args) => {
      const list = Reflect.apply(t, self, args);
      const base = list.find((v) => v.default) || list[0];
      if (!base) return list;
      if (!fake) {
        fake = Object.create(VP);
        const nm = NAMES[h(7) % NAMES.length];
        fakes.set(fake, { name: nm, voiceURI: nm, lang: base.lang, localService: base.localService, default: false, real: base });
      }
      return [...list, fake];
    });
    if (has('SpeechSynthesisUtterance')) {
      const UP = G.SpeechSynthesisUtterance.prototype;
      const d = Object.getOwnPropertyDescriptor(UP, 'voice');
      if (d && d.set) {
        Object.defineProperty(UP, 'voice', { ...d, set: proxy(d.set, { apply: (t, self, args) => Reflect.apply(t, self, [fakes.has(args[0]) ? fakes.get(args[0]).real : args[0]]) }) });
      }
    }
  }

  // ---- 最严那档: 屏幕报成网页窗口那么大 (真的屏幕多大、窗口在哪不告诉网站), 电池报插着电满的 ----
  const win = G.window === G ? G : null; // 网页的窗口 (worker 里没有)
  if (strict && win) {
    if (has('Screen')) {
      const S = G.Screen.prototype;
      getter(S, 'width', () => win.innerWidth);
      getter(S, 'height', () => win.innerHeight);
      getter(S, 'availWidth', () => win.innerWidth);
      getter(S, 'availHeight', () => win.innerHeight);
      getter(S, 'availLeft', () => 0);
      getter(S, 'availTop', () => 0);
      getter(S, 'colorDepth', () => 24);
      getter(S, 'pixelDepth', () => 24);
    }
    for (const name of ['outerWidth', 'outerHeight', 'screenX', 'screenY', 'screenLeft', 'screenTop']) {
      const d = Object.getOwnPropertyDescriptor(win, name);
      if (d && d.get) {
        const v = { outerWidth: () => win.innerWidth, outerHeight: () => win.innerHeight }[name] || (() => 0);
        Object.defineProperty(win, name, { ...d, get: proxy(d.get, { apply: () => v() }) });
      }
    }
    // 网页用小程序问「屏幕是不是这么宽」(matchMedia): 换成问网页窗口
    wrap(win, 'matchMedia', (t, self, args) => Reflect.apply(t, self, [String(args[0]).replace(/device-(width|height|aspect-ratio)/gi, '$1'), ...args.slice(1)]));
    if (has('BatteryManager')) {
      const B = G.BatteryManager.prototype;
      getter(B, 'charging', () => true);
      getter(B, 'level', () => 1);
      getter(B, 'chargingTime', () => 0);
      getter(B, 'dischargingTime', () => Infinity);
    }
  }

  // ---- 后台小程序: 网页临时做出来的 (blob:、data: 网址), 开的时候在前面塞上这个函数 ----
  const U = G.URL;
  if (typeof src === 'string' && has('Blob') && typeof U === 'function' && typeof U.createObjectURL === 'function') {
    const rawCreate = U.createObjectURL;
    const blobs = new Map(); // 网页做的 blob: 网址 → 那块数据
    const made = new Map(); // 原来的网址 → 塞好的网址 (同一个网址开两次用同一个, SharedWorker 才连得上同一个)
    wrap(U, 'createObjectURL', (t, self, args) => {
      const u = Reflect.apply(t, self, args);
      if (args[0] instanceof G.Blob) blobs.set(u, args[0]);
      return u;
    });
    wrap(U, 'revokeObjectURL', (t, self, args) => {
      const k = String(args[0]);
      blobs.delete(k);
      made.delete(k);
      return Reflect.apply(t, self, args);
    });
    const prelude = `(${src})(${JSON.stringify({ mode: cfg.mode, seed: cfg.seed })}, ${JSON.stringify(src)});\n`;
    const dataBody = (s) => {
      const m = /^data:([^,]*?)(;base64)?,([\s\S]*)$/i.exec(s);
      if (!m) return null;
      if (!m[2]) return decodeURIComponent(m[3]);
      const b = G.atob(m[3]);
      const u8 = new Uint8Array(b.length);
      for (let i = 0; i < b.length; i++) u8[i] = b.charCodeAt(i);
      return u8;
    };
    const fix = (url) => {
      const s = String(url);
      if (made.has(s)) return made.get(s);
      const body = s.startsWith('blob:') ? blobs.get(s) : /^data:/i.test(s) ? dataBody(s) : null;
      if (body == null) return null;
      const u = rawCreate.call(U, new G.Blob([prelude, body], { type: 'text/javascript' }));
      made.set(s, u);
      return u;
    };
    for (const name of ['Worker', 'SharedWorker']) {
      const d = Object.getOwnPropertyDescriptor(G, name);
      if (!d || typeof d.value !== 'function') continue;
      Object.defineProperty(G, name, {
        ...d,
        value: proxy(d.value, {
          construct(t, args, nt) {
            let u = null;
            try {
              u = fix(args[0]);
            } catch {}
            if (u) {
              try {
                return Reflect.construct(t, [u, ...args.slice(1)], nt);
              } catch {} // 网页的安全规定 (CSP、Trusted Types) 不让: 照原样开
            }
            return Reflect.construct(t, args, nt);
          },
        }),
      });
    }
  }
  // ---- 别的网站来的脚本写的 Cookie 最多留 7 天 (照 DuckDuckGo、Safari): 跟踪脚本常在你看的网站上写一个留一两年的编号 ----
  // cfg.cookie = { site: 这个网页的网站, maxAge: 秒 }; 写的时候往上看是谁在写 (调用的那串里有别的网站的脚本就算), 留得比 maxAge 久就改成 maxAge
  const ck = cfg.cookie;
  if (ck && ck.site && win && has('Document')) {
    const site = String(ck.site).toLowerCase();
    const maxAge = Number(ck.maxAge) || 604800;
    const sameSite = (host) => host === site || host.endsWith('.' + site);
    const fromOtherSite = () => {
      const E = G.Error;
      const lim = E.stackTraceLimit;
      let stack = '';
      try {
        E.stackTraceLimit = 50;
        stack = String(new E().stack || '');
      } catch {
      } finally {
        E.stackTraceLimit = lim;
      }
      for (const m of stack.matchAll(/\bhttps?:\/\/([^/\s:)]+)/g)) if (!sameSite(m[1].toLowerCase())) return true;
      return false;
    };
    // 「名字=值; max-age=…; expires=…; path=/」 留得太久: 去掉 expires、max-age, 换成 max-age=7 天; 关了网站就没的 (都没写) 不动
    const capped = (str) => {
      const parts = String(str).split(';');
      let age = null;
      let exp = null;
      for (const p of parts.slice(1)) {
        const i = p.indexOf('=');
        const k = (i < 0 ? p : p.slice(0, i)).trim().toLowerCase();
        const v = i < 0 ? '' : p.slice(i + 1).trim();
        if (k === 'max-age' && /^-?\d+$/.test(v)) age = Number(v);
        else if (k === 'expires') {
          const t = Date.parse(v);
          if (!Number.isNaN(t)) exp = (t - Date.now()) / 1000;
        }
      }
      const life = age != null ? age : exp;
      if (life == null || life <= maxAge) return null;
      const keep = parts.filter((p, i) => i === 0 || !/^\s*(max-age|expires)\s*(=|$)/i.test(p));
      return keep.join(';') + '; max-age=' + maxAge;
    };
    const D = G.Document.prototype;
    const cd = Object.getOwnPropertyDescriptor(D, 'cookie');
    if (cd && cd.set) {
      Object.defineProperty(D, 'cookie', {
        ...cd,
        set: proxy(cd.set, {
          apply: (t, self, args) => {
            const c = args.length ? capped(args[0]) : null;
            return Reflect.apply(t, self, c != null && fromOtherSite() ? [c] : args);
          },
        }),
      });
    }
    // 新的 cookieStore.set({ name, value, expires: 毫秒 }) 也一样
    if (has('CookieStore')) {
      wrap(G.CookieStore.prototype, 'set', (t, self, args) => {
        const o = args[0];
        if (o && typeof o === 'object' && typeof o.expires === 'number' && o.expires - Date.now() > maxAge * 1000 && fromOtherSite()) {
          return Reflect.apply(t, self, [{ ...o, expires: Date.now() + maxAge * 1000 }, ...args.slice(1)]);
        }
        return Reflect.apply(t, self, args);
      });
    }
  }

  // ---- 空白小框 (about:blank、srcdoc): 网页能抢先从里面拿没换过的东西, 网页一碰到小框就在里面也换一遍 ----
  // (小框打开真的网址时网页的放进去的那套会管, 不重复换: 只管 about: 开头的, 每个小框的那一套只换一次)
  if (win && has('HTMLIFrameElement')) {
    const done = new WeakSet();
    const inChild = (w) => {
      try {
        if (!w || w === win || !/^about:/.test(w.location.href)) return; // 别的网站的小框碰不到 (会出错), 跳过
        const key = w.Object;
        if (!key || done.has(key)) return;
        done.add(key);
        farble(cfg, src, w, originals);
      } catch {}
    };
    for (const name of ['HTMLIFrameElement', 'HTMLFrameElement', 'HTMLObjectElement']) {
      if (!has(name)) continue;
      const P = G[name].prototype;
      getter(P, 'contentWindow', (w) => (inChild(w), w));
      getter(P, 'contentDocument', (d) => (d && inChild(d.defaultView), d));
    }
  }
}

module.exports = farble;
