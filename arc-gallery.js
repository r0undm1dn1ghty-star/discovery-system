/* ═══ ArcGallery: ванильный порт React-компонента ReactHive (MIT, 21st.dev/@reacthive/arc-gallery).
   Тот же WebGL2-шейдер, та же физика: бесконечная лента панелей, вспухающих на скорости,
   драг/бросок/колесо, параллакс фото, reveal слева направо. Без React и без ключей. */
(function () {
  var pane = document.getElementById('arc');
  if (!pane || !window.ARC_ITEMS || !window.ARC_ITEMS.length) return;
  var items = window.ARC_ITEMS;

  var canvas = pane.querySelector('canvas');
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.__arcDiag = { ua: navigator.userAgent.slice(0, 90), rm: reduced, gl: null, ver: null, reason: null };

  /* Единый фолбэк: сетка карточек из того же списка + честная причина.
     Вызывается и когда GL-контекстов нет вовсе, и когда шейдер/линк не собрались —
     пустая сцена вместо ленты недопустима ни в одном из этих случаев. */
  function gridFallback(reason) {
    if (pane.dataset.arcFallback) return;
    pane.dataset.arcFallback = '1';
    __arcDiag.reason = reason;
    pane.classList.add('no-webgl');
    var list = document.getElementById('arc-list');
    items.forEach(function (it) {
      var li = document.createElement('li');
      var b = document.createElement('b'); b.textContent = it.title;
      var sp = document.createElement('span'); sp.textContent = it.caption;
      li.appendChild(b); li.appendChild(sp);
      list.appendChild(li);
    });
    var note = document.createElement('p');
    note.className = 'arc-gl-note';
    note.style.cssText = 'margin:14px 0 0;font-size:13px;color:#5b6474;text-align:center';
    note.textContent = 'Лента кейсов требует WebGL — в этом окне он недоступен. Открой сайт в обычном браузере.';
    pane.appendChild(note);
  }

  var gl = null, glErr = [];
  try { gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: true }); } catch (e) { glErr.push('webgl2: ' + e.message); }
  var isGL2 = !!gl;
  if (!gl) {
    try { gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: true }) || canvas.getContext('experimental-webgl', { premultipliedAlpha: true, antialias: true }); } catch (e2) { glErr.push('webgl: ' + e2.message); }
  }
  __arcDiag.gl = !!gl; __arcDiag.ver = isGL2 ? 2 : (gl ? 1 : null);
  if (!gl) { gridFallback(glErr.join('; ') || 'браузер не дал ни WebGL2, ни WebGL1'); return; }
  var n = items.length;

  /* Шейдеры в двух редакциях: GLSL ES 3.00 для WebGL2 и 1.00 для WebGL1-фолбэка
     (машины с выключенным аппаратным ускорением или блоклистом драйвера отдают
     webgl2 = null, но WebGL1 держат — лента должна жить в обоих случаях). */
  var VERT = isGL2
    ? '#version 300 es\nin vec2 aPos;uniform vec2 uView;uniform vec2 uCenter;uniform vec2 uSize;uniform float uBend;uniform float uDist;uniform float uReveal;out vec2 vUv;out float vBack;void main(){vec2 p=uCenter+aPos*uSize+vec2(0.0,(1.0-uReveal)*uSize.y*0.22);float nx=p.x/(uView.x*0.5);float g=exp(-pow(nx/0.5,2.0));float z=uBend*uDist*(0.2*g-0.1);float s=uDist/(uDist-z);gl_Position=vec4(p.x*s/(uView.x*0.5),-p.y*s/(uView.y*0.5),0.0,1.0);vUv=aPos+0.5;vBack=clamp(-z/(uDist*0.2),0.0,1.0);}'
    : 'attribute vec2 aPos;uniform vec2 uView;uniform vec2 uCenter;uniform vec2 uSize;uniform float uBend;uniform float uDist;uniform float uReveal;varying vec2 vUv;varying float vBack;void main(){vec2 p=uCenter+aPos*uSize+vec2(0.0,(1.0-uReveal)*uSize.y*0.22);float nx=p.x/(uView.x*0.5);float g=exp(-4.0*nx*nx);float z=uBend*uDist*(0.2*g-0.1);float s=uDist/(uDist-z);gl_Position=vec4(p.x*s/(uView.x*0.5),-p.y*s/(uView.y*0.5),0.0,1.0);vUv=aPos+0.5;vBack=clamp(-z/(uDist*0.2),0.0,1.0);}';
  var FRAG = isGL2
    ? '#version 300 es\nprecision highp float;uniform sampler2D uText;uniform sampler2D uPhoto;uniform vec2 uSize;uniform vec4 uImg;uniform float uRadius;uniform float uPhotoAspect;uniform float uPar;uniform float uSplit;uniform float uReveal;in vec2 vUv;in float vBack;out vec4 o;vec2 photoUv(vec2 local){float rect=uImg.z/uImg.w;vec2 fit=rect>uPhotoAspect?vec2(1.0,uPhotoAspect/rect):vec2(rect/uPhotoAspect,1.0);fit/=1.38;return(local-0.5)*fit+0.5+vec2(uPar*(1.0-fit.x)*0.5,0.0);}void main(){float edge=1.0-uReveal*1.12;float shown=smoothstep(edge-0.06,edge+0.06,vUv.y);if(shown<=0.0)discard;vec2 split=vec2(uSplit,0.0);vec4 tc=texture(uText,vUv);vec4 text=vec4(texture(uText,vUv+split).r,tc.g,texture(uText,vUv-split).b,tc.a);text.a=max(text.a,max(text.r,text.b));vec2 px=vUv*uSize;vec2 hs=uImg.zw*0.5;vec2 q=abs(px-(uImg.xy+hs))-hs+uRadius;float d=length(max(q,0.0))+min(max(q.x,q.y),0.0)-uRadius;float inside=1.0-smoothstep(-0.75,0.75,d);vec2 local=(px-uImg.xy)/uImg.zw;vec2 puv=photoUv(local);vec3 photo=vec3(texture(uPhoto,puv+split*1.4).r,texture(uPhoto,puv).g,texture(uPhoto,puv-split*1.4).b);vec4 col=vec4(photo.rgb*inside*(1.0-text.a)+text.rgb,inside*(1.0-text.a)+text.a);col.rgb*=1.0-vBack*0.3;o=col*shown;}'
    : 'precision highp float;uniform sampler2D uText;uniform sampler2D uPhoto;uniform vec2 uSize;uniform vec4 uImg;uniform float uRadius;uniform float uPhotoAspect;uniform float uPar;uniform float uSplit;uniform float uReveal;varying vec2 vUv;varying float vBack;vec2 photoUv(vec2 local){float rect=uImg.z/uImg.w;vec2 fit=rect>uPhotoAspect?vec2(1.0,uPhotoAspect/rect):vec2(rect/uPhotoAspect,1.0);fit/=1.38;return(local-0.5)*fit+0.5+vec2(uPar*(1.0-fit.x)*0.5,0.0);}void main(){float edge=1.0-uReveal*1.12;float shown=smoothstep(edge-0.06,edge+0.06,vUv.y);if(shown<=0.0)discard;vec2 split=vec2(uSplit,0.0);vec4 tc=texture2D(uText,vUv);vec4 text=vec4(texture2D(uText,vUv+split).r,tc.g,texture2D(uText,vUv-split).b,tc.a);text.a=max(text.a,max(text.r,text.b));vec2 px=vUv*uSize;vec2 hs=uImg.zw*0.5;vec2 q=abs(px-(uImg.xy+hs))-hs+uRadius;float d=length(max(q,0.0))+min(max(q.x,q.y),0.0)-uRadius;float inside=1.0-smoothstep(-0.75,0.75,d);vec2 local=(px-uImg.xy)/uImg.zw;vec2 puv=photoUv(local);vec3 photo=vec3(texture2D(uPhoto,puv+split*1.4).r,texture2D(uPhoto,puv).g,texture2D(uPhoto,puv-split*1.4).b);vec4 col=vec4(photo.rgb*inside*(1.0-text.a)+text.rgb,inside*(1.0-text.a)+text.a);col.rgb*=1.0-vBack*0.3;gl_FragColor=col*shown;}';

  function shader(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn('ArcGallery shader:', gl.getShaderInfoLog(s));
    return s;
  }
  var vs = shader(gl.VERTEX_SHADER, VERT);
  var fs = shader(gl.FRAGMENT_SHADER, FRAG);
  var prog = gl.createProgram();
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gridFallback('шейдер не собрался: ' + (gl.getProgramInfoLog(prog) || 'нет лога').slice(0, 120)); return; }
  var SX = 48, SY = 6, verts = [], idx = [];
  for (var j = 0; j <= SY; j++) for (var i = 0; i <= SX; i++) verts.push(i / SX - 0.5, j / SY - 0.5);
  for (j = 0; j < SY; j++) for (i = 0; i < SX; i++) {
    var a = j * (SX + 1) + i;
    idx.push(a, a + 1, a + SX + 1, a + 1, a + SX + 2, a + SX + 1);
  }
  var vao = null;
  if (isGL2) { vao = gl.createVertexArray(); gl.bindVertexArray(vao); }
  var vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  var ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  function u(name) { return gl.getUniformLocation(prog, name); }
  var U = { view: u('uView'), center: u('uCenter'), size: u('uSize'), bend: u('uBend'), dist: u('uDist'), split: u('uSplit'), reveal: u('uReveal'), text: u('uText'), photo: u('uPhoto'), img: u('uImg'), radius: u('uRadius'), aspect: u('uPhotoAspect'), par: u('uPar') };

  var RATIO = 1.48, CURVE = 1, SPLIT = 1, PARALLAX = 1;
  var pictures = items.map(function (it) {
    var img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.src = it.image;
    return img;
  });
  var textures = items.map(function () { return gl.createTexture(); });
  var photos = items.map(function () { return gl.createTexture(); });
  function upload(i) {
    var img = pictures[i];
    if (!img.complete || !img.naturalWidth) return;
    gl.bindTexture(gl.TEXTURE_2D, photos[i]);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    if (isGL2) { // NPOT-текстура с mipmap в WebGL1 неполная (чёрная) — только LINEAR
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  var family = getComputedStyle(pane).fontFamily;
  var W = 0, H = 0, dpr = 1;
  var size = { w: 0, h: 0, img: 0, top: 0, name: 0, cap: 0, wrap: 0 };
  var gap = 0;
  var mctx = null;

  function paint(i) {
    var it = items[i];
    var cw = Math.round(size.w * dpr), ch = Math.round(size.h * dpr);
    if (!cw || !ch) return;
    var c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    var g = c.getContext('2d');
    g.textBaseline = 'top';
    // заголовок над кадром — кто получит агента; не вылезает за карточку
    var nm = size.name * dpr;
    g.font = '600 ' + nm + 'px ' + family;
    if (it.title && g.measureText(it.title).width > cw) g.font = '600 ' + Math.max(14, Math.floor(nm * cw / g.measureText(it.title).width)) + 'px ' + family;
    g.fillStyle = '#1b2a6b';
    g.fillText(it.title, 0, 0);
    var imgTop = Math.round(size.top * dpr), imgH = Math.round(size.img * dpr), cx = cw / 2, hw = cw * 0.5;
    // внутри кадра: адресат (тег) — не шире hair-линии
    var tpx = Math.max(Math.round(size.w * 0.038 * dpr), 12);
    g.font = '600 ' + tpx + 'px ' + family;
    var tw = g.measureText(it.tag || '').width;
    if (tw > hw) { g.font = '600 ' + Math.max(11, Math.floor(tpx * hw / tw)) + 'px ' + family; tw = g.measureText(it.tag || '').width; }
    g.fillStyle = '#8fa8ff';
    g.fillText(it.tag || '', cx - tw / 2, imgTop + imgH * 0.13);
    // метрика белым
    var mf = Math.max(Math.round(size.w * 0.155 * dpr), 28);
    g.font = '600 ' + mf + 'px ' + family;
    g.fillStyle = '#eef2fb';
    var mb = g.measureText(it.metric || '').width;
    g.fillText(it.metric || '', cx - mb / 2, imgTop + imgH * 0.24);
    // hair-линии
    g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(cx - hw / 2, imgTop + imgH * 0.62); g.lineTo(cx + hw / 2, imgTop + imgH * 0.62); g.stroke();
    g.beginPath(); g.moveTo(cx - hw / 2, imgTop + imgH * 0.88); g.lineTo(cx + hw / 2, imgTop + imgH * 0.88); g.stroke();
    // строка эффекта — не шире hair-линий
    g.font = '500 ' + Math.max(Math.round(size.w * 0.038 * dpr), 12) + 'px ' + family;
    var lb = g.measureText(it.line || '').width;
    if (lb > hw) { var lpx = Math.max(11, Math.floor(Math.round(size.w * 0.038 * dpr) * hw / lb)); g.font = '500 ' + lpx + 'px ' + family; lb = g.measureText(it.line || '').width; }
    g.fillStyle = '#b9c1d6';
    g.fillText(it.line || '', cx - lb / 2, imgTop + imgH * 0.70);
    // подпись под кадром — было → стало с уликой
    if (it.caption) {
      var fsz = size.cap * dpr;
      g.font = '500 ' + fsz + 'px ' + family;
      g.fillStyle = 'rgba(65,74,94,0.95)';
      var line = '', y = imgTop + imgH + fsz * 1.1;
      var words = it.caption.split(' ');
      for (var k = 0; k < words.length; k++) {
        var test = line ? line + ' ' + words[k] : words[k];
        if (g.measureText(test).width > size.wrap * dpr && line) { g.fillText(line, 0, y); line = words[k]; y += fsz * 1.35; }
        else line = test;
      }
      if (line) g.fillText(line, 0, y);
    }
    gl.bindTexture(gl.TEXTURE_2D, textures[i]);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  function paintAll() { items.forEach(function (_, i) { paint(i); }); }

  function layout() {
    W = pane.clientWidth; H = pane.clientHeight;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    var phone = W < 640;
    var upright = !phone && W < 1024 && H > W;
    var wrapK = phone ? 0.92 : 0.90;
    if (!mctx) mctx = document.createElement('canvas').getContext('2d');

    /* Счёт строк подписи — на РЕАЛЬНОМ кегле и ширине wrap. Раньше мерили на 19px/454,
       а рисовали на 15px и ширине карточки: реальных строк выходило больше бюджета, и
       подпись уезжала под низ карточки. */
    function measureLines(w) {
      var cap = Math.max(w * 0.042, 15), wrap = w * wrapK, mx = 0;
      mctx.font = '500 ' + cap + 'px ' + family;
      items.forEach(function (it) {
        if (!it.caption) return;
        var n = 1, cur = '', words = it.caption.split(' ');
        for (var k = 0; k < words.length; k++) {
          var t = cur ? cur + ' ' + words[k] : words[k];
          if (mctx.measureText(t).width > wrap && cur) { n++; cur = words[k]; } else cur = t;
        }
        if (n > mx) mx = n;
      });
      return mx;
    }
    var capOf = function (x) { return Math.max(x * 0.042, 15); };
    var nameOf = function (x) { return Math.max(x * 0.056, 17); };
    /* Фактическая высота карточки. Обратная алгебра врёт: при w<357 кегль подписи
       упирается в 15px, и «0.042*w» занижает высоту на десятки пикселей. */
    function cardH(w, lines) {
      return nameOf(w) * 1.6 + w / RATIO + capOf(w) * (1.1 + 1.35 * lines);
    }

    /* Карточка центрируется на H*0.075 (frame: cy = H*0.075), поэтому снизу доступно
       H/2 − H*0.075 = 0.425*H, то есть высота карточки ≤ 0.85*H. Сцена по CSS —
       clamp(440,62vh,620), этого мало: растим её под фактическую высоту карточки. */
    var PANE_CAP = 900;
    function fits(linesAt) {
      return function (w) { return cardH(w, linesAt(w) + 1); };
    }
    var maxW = phone ? Math.min(W * 0.8, 380) : upright ? Math.min(W * 0.64, 560) : Math.min(W * 0.36, 420);
    var f = fits(measureLines);
    var need = f(maxW), budget = H * 0.85;
    if (need > budget) {
      var grow = Math.min(PANE_CAP, Math.ceil(need / 0.85));
      if (grow > H + 2) { pane.style.height = grow + 'px'; H = pane.clientHeight; budget = H * 0.85; }
    }
    var w = maxW;
    /* если и в выросшей сцене не влезает (низкий экран + длинная подпись) — сужаем,
       но не ниже 240px: карточка уже нечитаема */
    if (f(w) > budget) {
      var lo = Math.min(240, w);
      for (var i = 0; i < 14; i++) {
        var mid = (lo + w) / 2;
        if (f(mid) <= budget) lo = mid; else w = mid;
      }
      w = lo;
    }
    /* запас на округление рендера: одна строка сверх фактического замера */
    var maxLines = measureLines(w) + 1;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    var name = nameOf(w);
    var cap = capOf(w);
    var wrap = w * wrapK;
    var top = name * 1.6;
    var img = w / RATIO;
    size = { w: w, h: top + img + cap * (1.1 + 1.35 * maxLines), img: img, top: top, name: name, cap: cap, wrap: wrap };
    gap = phone ? 14 : upright ? 18 : 22;
    paintAll();
    }

  var raf = 0, then = performance.now(), started = false;
  var pos = { x: 0, v: 0 }, bend = { x: 0, v: 0 };
  var drag = { off: 0, vel: 0, down: false, x: 0, t: 0, v: 0, moved: 0, id: -1 };
  var born = performance.now();
  var ptr = { x: 0, y: 0, tx: 0, ty: 0, inside: false };
  var hovered = -1;
  var hits = [];

  function clamp(v, a, b) { a = a === undefined ? 0 : a; b = b === undefined ? 1 : b; return Math.min(b, Math.max(a, v)); }

  function frame(now) {
    var dt = Math.min(0.05, (now - then) / 1000);
    then = now;
    var stepPx = size.w + gap;
    if (!drag.down) { drag.off += drag.vel * dt; drag.vel *= Math.exp(-dt * 2.2); }
    var goal = drag.off;
    if (!started) { pos.x = goal; started = true; }
    var sub = Math.ceil(dt / 0.008);
    for (var q = 0; q < sub; q++) {
      var h = dt / sub;
      pos.v += (34 * (goal - pos.x) - 2 * Math.sqrt(34) * 0.95 * pos.v) * h;
      pos.x += pos.v * h;
      var target = reduced ? 0 : Math.min(1.4, Math.abs(pos.v) * 0.55) * CURVE;
      bend.v += (28 * (target - bend.x) - 2 * Math.sqrt(28) * 0.8 * bend.v) * h;
      bend.x += bend.v * h;
    }
    var spl = reduced ? 0 : clamp(pos.v * 0.0022, -0.008, 0.008) * SPLIT;

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(prog);
    if (isGL2) gl.bindVertexArray(vao); // в WebGL1 атрибуты и буферы остаются связанными с инициализации
    gl.uniform2f(U.view, W, H);
    gl.uniform2f(U.size, size.w, size.h);
    gl.uniform1f(U.bend, bend.x);
    gl.uniform1f(U.dist, Math.max(900, W * 1.1));
    gl.uniform1f(U.split, spl);
    gl.uniform1i(U.text, 0);
    gl.uniform1i(U.photo, 1);
    gl.uniform4f(U.img, 0, size.top, size.w, size.img);
    gl.uniform1f(U.radius, 14);
    var cy = H * 0.075;
    hovered = -1;
    hits.length = 0;
    var since = reduced ? 99 : (performance.now() - born) / 1000;
    var base = Math.floor(pos.x);
    var reach = Math.ceil((W / 2 + size.w) / stepPx) + 1;
    for (var k = base - reach; k <= base + reach; k++) {
      var i = ((k % n) + n) % n;
      if (!pictures[i].complete || !pictures[i].naturalWidth) continue; // фото ещё не загружено — кадр не рисуется (иначе чёрный край)
      var x = (k - pos.x) * stepPx;
      if (Math.abs(x) > W / 2 + size.w) continue;
      var t = clamp((since - 0.15 - ((x + W / 2) / W) * 0.45) / 1.1);
      var rv = 1 - Math.pow(1 - t, 3);
      if (rv <= 0) continue;
      gl.uniform1f(U.reveal, rv);
      gl.uniform1f(U.par, clamp(x / (W * 0.5), -1.4, 1.4) * PARALLAX);
      gl.uniform1f(U.aspect, pictures[i].naturalWidth ? pictures[i].naturalWidth / pictures[i].naturalHeight : RATIO);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, photos[i]);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, textures[i]);
      gl.uniform2f(U.center, x, cy);
      hits.push({ x: x, i: i });
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
      var top = cy - size.h / 2 + size.top;
      if (ptr.inside && !drag.down && Math.abs(ptr.tx - x) < size.w / 2 && ptr.ty > top && ptr.ty < top + size.img) hovered = i;
    }
    canvas.style.cursor = hovered >= 0 ? 'pointer' : '';

    var moving = (Number.isFinite(since) && since < 2) || Math.abs(goal - pos.x) > 1e-4 || Math.abs(pos.v) > 1e-3 || bend.x > 1e-3 || Math.abs(bend.v) > 1e-3 || drag.down || Math.abs(drag.vel) > 1e-3;
    if (visible && moving) raf = requestAnimationFrame(frame);
    else running = false;
  }

  var running = false, visible = true;
  function wake() {
    if (running || !visible) return;
    running = true;
    then = performance.now();
    raf = requestAnimationFrame(frame);
  }
  var io = new IntersectionObserver(function (e) { visible = e[0].isIntersecting; wake(); }, { rootMargin: '100px' });
  io.observe(pane);

  layout();
  var booted = false;
  function boot() {
    if (booted) { wake(); return; }
    booted = true;
    paintAll();
    items.forEach(function (_, i) { upload(i); });
    born = performance.now();
    wake();
  }
  pictures.forEach(function (img, i) { img.addEventListener('load', function () { upload(i); wake(); }); });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { layout(); boot(); });
  }
  setTimeout(boot, 1800); // страховка: если шрифты зависли — стартуем тем, что есть
  born = Infinity;
  var timer = 0;
  if (window.ResizeObserver) {
    var ro = new ResizeObserver(function () {
      clearTimeout(timer);
      timer = window.setTimeout(function () { layout(); wake(); }, 80);
    });
    ro.observe(pane);
  }
  wake();

  function onMove(e) {
    if (e.pointerType === 'touch') return;
    var b = pane.getBoundingClientRect();
    ptr.tx = e.clientX - b.left - b.width / 2;
    ptr.ty = e.clientY - b.top - b.height / 2;
    if (!ptr.inside) { ptr.x = ptr.tx; ptr.y = ptr.ty; }
    ptr.inside = true;
    wake();
  }
  function onLeave() { ptr.inside = false; wake(); }
  function onDown(e) {
    if (reduced || e.button !== 0) return;
    drag.down = true; drag.id = e.pointerId; drag.x = e.clientX;
    drag.t = performance.now(); drag.v = 0; drag.vel = 0; drag.moved = 0;
    wake();
  }
  function onDrag(e) {
    if (!drag.down || e.pointerId !== drag.id) return;
    var now = performance.now();
    var dx = e.clientX - drag.x;
    drag.moved += Math.abs(dx);
    if (drag.moved > 6 && !pane.hasPointerCapture(e.pointerId)) pane.setPointerCapture(e.pointerId);
    var step = Math.max(1, size.w + gap);
    drag.off -= dx / step;
    var v = -dx / step / Math.max(0.008, (now - drag.t) / 1000);
    drag.v += (v - drag.v) * 0.35;
    drag.x = e.clientX; drag.t = now;
  }
  function onUp(e) {
    if (!drag.down || e.pointerId !== drag.id) return;
    drag.down = false;
    drag.vel = clamp(drag.v, -6, 6);
    wake();
  }
  function onClick(e) {
    if (drag.moved > 6) return;
    var at = hovered;
    if (at < 0) {
      var b = pane.getBoundingClientRect();
      var tx = e.clientX - b.left - b.width / 2;
      var ty = e.clientY - b.top - b.height / 2;
      var top = H * 0.075 - size.h / 2 + size.top;
      var hit = null;
      for (var k = 0; k < hits.length; k++) {
        if (Math.abs(tx - hits[k].x) < size.w / 2 && ty > top && ty < top + size.img) { hit = hits[k]; break; }
      }
      if (hit) at = hit.i;
    }
    if (at >= 0 && items[at].href) window.location.assign(items[at].href);
  }
  function onWheel(e) {
    if (reduced) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) return; // вертикальный скролл — странице
    e.preventDefault();
    var unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1;
    var d = e.deltaX * unit;
    drag.vel = 0;
    drag.off += (d / Math.max(1, size.w + gap)) * 0.9;
    wake();
  }
  pane.addEventListener('wheel', onWheel, { passive: false });
  pane.addEventListener('pointermove', onMove);
  pane.addEventListener('pointerleave', onLeave);
  pane.addEventListener('pointerdown', onDown);
  pane.addEventListener('pointermove', onDrag);
  pane.addEventListener('pointerup', onUp);
  pane.addEventListener('pointercancel', onUp);
  canvas.addEventListener('click', onClick);
  // телеметрия для отладки (читается вручную из консоли)
  window.__arcDebug = function () {
    var g = document.createElement('canvas').getContext('2d');
    return { items: n, W: W, H: H, booted: booted, born: born, running: running, visible: visible,
      canvas: canvas.width + 'x' + canvas.height, fonts: document.fonts ? document.fonts.status : 'none',
      gl2: !!gl, glVer: isGL2 ? 2 : 1, size: { w: size.w, h: size.h, cap: size.cap, wrap: size.wrap, name: size.name },
      capBottom: items.map(function (it) {
        g.font = '500 ' + size.cap + 'px ' + family;
        var line = '', k = 0, words = (it.caption || '').split(' ');
        for (var j = 0; j < words.length; j++) {
          var t = line ? line + ' ' + words[j] : words[j];
          if (g.measureText(t).width > size.wrap && line) { k++; line = words[j]; } else line = t;
        }
        if (line) k++;
        return { t: it.title, lines: k, bottom: size.top + size.img + size.cap * 1.1 + (k - 1) * size.cap * 1.35 + size.cap * 0.78 };
      })
    };
  };
})();
