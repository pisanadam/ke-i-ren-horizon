import { QUALITY, PRESET, PRESET_KEYS, PRESET_NAMES, PRESET_LIVE } from '../quality.js';

const KEY = 'ankara-surus-ayarlar';

/**
 * Settings, laid out the way Minecraft lays out its video options: a grid of
 * cells you click to cycle through the values, grouped under a few tabs.
 *
 * Anything that can change while the engine is running does so immediately;
 * the handful that need the world rebuilding say so and take effect on the
 * next load.
 */
const DEFS = [
  // ---------------------------------------------------------------- görüntü
  {
    tab: 'video', key: 'preset', label: 'Grafik profili', preset: true,
    values: PRESET_KEYS.map((k) => ({ v: k, t: PRESET_NAMES[k] })),
    // the one this load was built with, whichever way it was chosen
    def: () => PRESET,
    note: 'Düşük, Orta, Yüksek, Çok yüksek ve Ultra. Çözünürlük, gölge, yansıma ve ' +
      'görüş mesafesi hemen değişir; bina ve ağaç sayısı, yakın apartman ayrıntısı, ' +
      'gölge haritası ve tuğla sayısı sayfa yeniden yüklenince uygulanır.'
  },
  {
    tab: 'video', key: 'viewDistance', label: 'Görüş mesafesi', live: true,
    values: [
      { v: 1, t: 'Kısa' }, { v: 2, t: 'Normal' },
      { v: 3, t: 'Uzak' }, { v: 4, t: 'Çok uzak' }, { v: 5, t: 'Aşırı' }
    ],
    def: () => QUALITY.chunkRadius,
    note: 'Zeminin ne kadar uzağa örüleceği ve şehrin ne kadarının çizileceği. ' +
      'Dünya tek seferde kurulur; bu ayar yalnızca ne kadarının çizildiğini belirler.'
  },
  {
    tab: 'video', key: 'shadows', label: 'Gölgeler', live: true,
    values: [{ v: 0, t: 'Kapalı' }, { v: 1, t: 'Düşük' }, { v: 2, t: 'Yüksek' }],
    def: () => 2
  },
  {
    tab: 'video', key: 'reflections', label: 'Yansımalar', live: true,
    values: [{ v: 0, t: 'Kapalı' }, { v: 1, t: 'Gökyüzü' }, { v: 2, t: 'Dinamik' }, { v: 3, t: 'Keskin' }],
    def: () => PRESET_LIVE[QUALITY.preset]?.reflections ?? (QUALITY.tier === 'mobile' ? 1 : 2),
    note: 'Boyanın ve camın neyi yansıttığı. Dinamik, çevredeki binaları da yansıtır; ' +
      'gökyüzü çok daha ucuzdur. Keskin, dört kat çözünürlükte ve daha sık yakalar: ' +
      'araç boyasında binalar net görünür, ama en pahalısıdır.'
  },
  {
    tab: 'video', key: 'bloom', label: 'Işık taşması (bloom)', live: true,
    values: [{ v: 0, t: 'Kapalı' }, { v: 1, t: 'Hafif' }, { v: 2, t: 'Güçlü' }],
    def: () => PRESET_LIVE[QUALITY.preset]?.bloom ?? 0,
    note: 'Farların, sokak lambalarının ve güneş parlamalarının etrafa taşan ışığı. ' +
      'Düşük ve Orta profillerde kapalıdır.'
  },
  {
    tab: 'video', key: 'envLight', label: 'Gökyüzü aydınlatması', live: true,
    values: [{ v: 0.06, t: 'Zayıf' }, { v: 0.10, t: 'Normal' }, { v: 0.16, t: 'Güçlü' }],
    def: () => 0.10,
    note: 'Gökyüzünün sahneyi ne kadar aydınlattığı ve boyanın onu ne kadar yansıttığı.'
  },
  {
    tab: 'video', key: 'resScale', label: 'Çözünürlük ölçeği', live: true,
    values: [
      { v: 0.6, t: '%60' }, { v: 0.75, t: '%75' }, { v: 0.9, t: '%90' },
      { v: 1, t: '%100' }, { v: 1.25, t: '%125' }, { v: 1.5, t: '%150' }
    ],
    def: () => 1,
    note: 'Sahne bu oranda çizilip ekrana ölçeklenir. Düşürmek en çok kare hızı kazandıran ayardır.'
  },
  {
    tab: 'video', key: 'fpsTarget', label: 'Kare hızı hedefi', live: true,
    values: [
      { v: 0, t: 'Kapalı' }, { v: 30, t: '30 fps' }, { v: 60, t: '60 fps' },
      { v: 90, t: '90 fps' }, { v: 120, t: '120 fps' }
    ],
    def: () => 60,
    note: 'Oyun bu kare hızını tutturmak için çözünürlüğü kendi ayarlar: yetişemezse ' +
      'düşürür, yer kalınca geri yükseltir (en fazla %40 düşer). Kapalıyken çözünürlük ' +
      'yukarıdaki orana sabitlenir.'
  },
  {
    tab: 'video', key: 'antialias', label: 'Kenar yumuşatma', reload: true,
    values: [{ v: 1, t: 'Açık' }, { v: 0, t: 'Kapalı' }],
    def: () => 1,
    note: 'Kapatmak zayıf ekran kartlarında gözle görülür kare hızı kazandırır; ' +
      'karşılığında kenarlar biraz tırtıklı olur.'
  },
  {
    tab: 'video', key: 'farClip', label: 'Maks. görüş uzaklığı', live: true,
    values: [
      { v: 600, t: '600 m' }, { v: 1200, t: '1,2 km' }, { v: 2000, t: '2 km' },
      { v: 3200, t: '3,2 km' }, { v: 6000, t: '6 km' }
    ],
    def: () => 6000,
    note: 'Bu mesafeden ötesi hiç çizilmez. Düşürmek uzak şehir siluetini kırpar ama çok hızlandırır.'
  },
  {
    tab: 'video', key: 'culling', label: 'Yüz ayıklama', live: true,
    values: [
      { v: 1, t: 'Açık' }, { v: 2, t: 'Agresif' }, { v: 0, t: 'Kapalı' }
    ],
    def: () => 1,
    note: 'Arkaya bakan yüzeyler çizilmez. Agresif, çift yüzlü yüzeyleri de teke indirir.'
  },
  {
    tab: 'video', key: 'streamBudget', label: 'Yükleme iş payı', live: true,
    values: [
      { v: 2, t: 'Çok az' }, { v: 4, t: 'Az' }, { v: 6, t: 'Normal' },
      { v: 10, t: 'Çok' }, { v: 16, t: 'Aşırı' }
    ],
    def: () => Math.max(3, Math.min(10, (navigator.hardwareConcurrency || 4))),
    note: 'Zemin, görüş mesafesi kadar parça parça örülür. Bu değer her karede ' +
      'buna en fazla kaç milisaniye ayrılacağını söyler: yüksek değer daha hızlı ' +
      'yüklenir ama kare hızını takabilir.'
  },
  {
    tab: 'video', key: 'fog', label: 'Sis mesafesi', live: true,
    values: [{ v: 0.6, t: 'Yakın' }, { v: 1, t: 'Normal' }, { v: 1.5, t: 'Uzak' }, { v: 2.4, t: 'Kapalı gibi' }],
    def: () => 1
  },
  {
    tab: 'video', key: 'particles', label: 'Parçacıklar', live: true,
    values: [{ v: 0, t: 'Kapalı' }, { v: 0.5, t: 'Az' }, { v: 1, t: 'Normal' }, { v: 1.6, t: 'Çok' }],
    def: () => 1,
    note: 'Lastik dumanı ve toz.'
  },
  {
    tab: 'video', key: 'skidMarks', label: 'Lastik izleri', live: true,
    values: [{ v: 0, t: 'Kapalı' }, { v: 1, t: 'Açık' }],
    def: () => 1
  },
  {
    tab: 'video', key: 'fps', label: 'FPS göstergesi', live: true,
    values: [{ v: 1, t: 'Açık' }, { v: 0, t: 'Kapalı' }],
    def: () => 1
  },
  {
    tab: 'video', key: 'buildings', label: 'Bina yoğunluğu', reload: true,
    values: [{ v: 0.4, t: 'Az' }, { v: 0.7, t: 'Normal' }, { v: 1, t: 'Yoğun' }, { v: 1.4, t: 'Çok yoğun' }],
    def: () => 1
  },
  {
    tab: 'video', key: 'trees', label: 'Ağaç yoğunluğu', reload: true,
    values: [{ v: 0.4, t: 'Az' }, { v: 0.7, t: 'Normal' }, { v: 1, t: 'Yoğun' }, { v: 1.5, t: 'Orman' }],
    def: () => 1
  },

  // -------------------------------------------------------------------- ses
  { tab: 'ses', key: 'volMaster', label: 'Ana ses', live: true, slider: [0, 1], def: () => 0.7 },
  { tab: 'ses', key: 'volEngine', label: 'Motor', live: true, slider: [0, 1], def: () => 1 },
  { tab: 'ses', key: 'volAmbient', label: 'Çevre sesi', live: true, slider: [0, 1], def: () => 1 },
  { tab: 'ses', key: 'volTyres', label: 'Lastik ve fren', live: true, slider: [0, 1], def: () => 1 },

  // ------------------------------------------------------------------ oyun
  {
    tab: 'oyun', key: 'traffic', label: 'Trafik yoğunluğu', live: true,
    values: [{ v: 0, t: 'Yok' }, { v: 0.5, t: 'Az' }, { v: 1, t: 'Normal' }, { v: 1.5, t: 'Yoğun' }],
    def: () => 1
  },
  {
    tab: 'oyun', key: 'pedestrians', label: 'Yaya sayısı', live: true,
    values: [{ v: 0, t: 'Yok' }, { v: 0.5, t: 'Az' }, { v: 1, t: 'Normal' }],
    def: () => 1
  },
  {
    tab: 'oyun', key: 'clockSpeed', label: 'Gün döngüsü hızı', live: true,
    values: [{ v: 0, t: 'Durdur' }, { v: 0.5, t: 'Yavaş' }, { v: 1, t: 'Normal' }, { v: 3, t: 'Hızlı' }],
    def: () => 1
  },
  {
    tab: 'oyun', key: 'wreck', label: 'Araç hurdaya çıksın', live: true,
    values: [{ v: 1, t: 'Açık' }, { v: 0, t: 'Kapalı' }],
    def: () => 1,
    note: 'Kapalıyken kaporta yine yamulur ama araç hiçbir zaman patlamaz; ' +
      'hasar göstergesi dolu kalır ve sürmeye devam edersin.'
  },
  {
    tab: 'oyun', key: 'camShake', label: 'Kamera sarsıntısı', live: true,
    values: [{ v: 0, t: 'Kapalı' }, { v: 0.5, t: 'Az' }, { v: 1, t: 'Normal' }],
    def: () => 1
  },
  {
    tab: 'oyun', key: 'units', label: 'Hız birimi', live: true,
    values: [{ v: 0, t: 'km/s' }, { v: 1, t: 'mph' }],
    def: () => 0
  }
];

export class Settings {
  constructor(game) {
    this.game = game;
    this.el = document.getElementById('settings');
    this.grid = document.getElementById('settings-grid');
    this.note = document.getElementById('settings-note');
    this.tab = 'video';
    this.values = {};

    for (const d of DEFS) this.values[d.key] = d.def();
    this._load();
    // the panel shows the profile actually running (a ?kalite= link wins)
    this.values.preset = PRESET;

    for (const b of this.el.querySelectorAll('.settings-tabs .tab')) {
      b.addEventListener('click', () => {
        this.tab = b.dataset.tab;
        for (const o of this.el.querySelectorAll('.settings-tabs .tab')) o.classList.toggle('on', o === b);
        this._render();
      });
    }
    document.getElementById('settings-close').addEventListener('click', () => this.close());
    /**
     * One press for people who would rather have the frames.
     *
     * Everything here is a setting they could reach on their own; the button
     * exists because knowing *which* five of twelve to move is the hard part.
     * The two that cost the most for what they give — resolution and the
     * shadow map — come down furthest, and the shape of the city is left alone
     * so it still looks like Ankara.
     */
    document.getElementById('settings-fast')?.addEventListener('click', () => {
      Object.assign(this.values, {
        resScale: 0.75, shadows: 1, reflections: 1, bloom: 0, viewDistance: 2,
        particles: 0.5, fog: 1, fpsTarget: 60, antialias: 0
      });
      this._save();
      this.applyAll();
      this._render();
      this._say('Performans ayarları uygulandı. Kenar yumuşatma yeni açılışta kapanır.');
    });

    document.getElementById('settings-reload')?.addEventListener('click', () => {
      this._save();
      // a ?kalite= in the address would override the profile just picked
      const url = new URL(window.location.href);
      url.searchParams.delete('kalite');
      window.location.replace(url.toString());
    });

    document.getElementById('settings-reset').addEventListener('click', () => {
      for (const d of DEFS) this.values[d.key] = d.def();
      Object.assign(this.values, PRESET_LIVE[this.values.preset] || {});
      this._save();
      this.applyAll();
      this._render();
      this._pendingReload(this.values.preset !== PRESET);
      this._say('Varsayılan ayarlara dönüldü.');
    });

    this._render();
  }

  get(key) { return this.values[key]; }

  /** Shows the reload button while the chosen profile is not the one running. */
  _pendingReload(on) {
    document.getElementById('settings-reload')?.classList.toggle('hidden', !on);
  }

  /**
   * What the game is actually running on.
   *
   * Everything is drawn by the GPU already — that is what WebGL is — but there
   * is no way to see that from inside the game, so the adapter name goes on the
   * screen. The core count is there because it is what the streaming budget is
   * sized from; the simulation itself is one thread, as all JavaScript is.
   */
  _showHardware() {
    const el = document.getElementById('settings-hw');
    if (!el) return;
    if (!this._hw) {
      let gpu = 'bilinmiyor';
      try {
        const gl = this.game.renderer.getContext();
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        gpu = (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || gpu;
      } catch { /* eklenti yok */ }
      this._hw = { gpu, cores: navigator.hardwareConcurrency || '?' };
    }
    // The rest is read fresh every time the panel opens: it is the live state
    // of the three things that have ever made this game render a black world,
    // so a screenshot of this line says which one it was.
    const g = this.game;
    const canvas = g.renderer.domElement;
    const refl = g.reflections;
    const sun = g.skyEnv?.sun;
    const shadow = sun?.castShadow ? `${sun.shadow.mapSize.x} px` : 'kapalı';
    const env = refl?.broken ? 'bozuk, kapatıldı' : (refl?.mode ?? 'kapalı');
    el.textContent =
      `Ekran kartı: ${this._hw.gpu} · ${this._hw.cores} çekirdek · ` +
      `çizim ${canvas.width}×${canvas.height} (×${(g._resAuto ?? 1).toFixed(2)}) · ` +
      `yansıma ${env} · gölge ${shadow}`;
  }

  _load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      for (const d of DEFS) {
        if (saved[d.key] !== undefined) this.values[d.key] = saved[d.key];
      }
    } catch { /* bozuk kayıt varsayılanı bozmasın */ }
  }

  _save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch { /* özel mod */ }
  }

  _say(msg) {
    if (this.note) this.note.textContent = msg || '';
  }

  _render() {
    this.grid.innerHTML = '';
    for (const d of DEFS) {
      if (d.tab !== this.tab) continue;
      const cell = document.createElement('button');
      cell.className = 'opt';
      cell.type = 'button';

      if (d.slider) {
        cell.classList.add('wide');
        const name = document.createElement('span');
        name.textContent = d.label;
        const input = document.createElement('input');
        input.type = 'range';
        input.min = d.slider[0];
        input.max = d.slider[1];
        input.step = 0.05;
        input.value = this.values[d.key];
        const val = document.createElement('span');
        val.className = 'val';
        val.textContent = `%${Math.round(this.values[d.key] * 100)}`;
        input.addEventListener('input', () => {
          this.values[d.key] = +input.value;
          val.textContent = `%${Math.round(this.values[d.key] * 100)}`;
          this.applyAll();
          this._save();
        });
        // the slider must not also fire the cell's cycle handler
        input.addEventListener('click', (e) => e.stopPropagation());
        cell.append(name, input, val);
      } else {
        const cur = d.values.findIndex((o) => o.v === this.values[d.key]);
        const idx = cur < 0 ? 0 : cur;
        const name = document.createElement('span');
        name.textContent = d.label;
        const val = document.createElement('span');
        val.className = 'val';
        val.textContent = d.values[idx].t;
        cell.append(name, val);
        cell.addEventListener('click', () => {
          const now = d.values.findIndex((o) => o.v === this.values[d.key]);
          const next = d.values[(now + 1 + d.values.length) % d.values.length];
          this.values[d.key] = next.v;
          val.textContent = next.t;
          if (d.preset) {
            // a profile moves every setting it covers, so the grid is redrawn
            Object.assign(this.values, PRESET_LIVE[next.v] || {});
            this.applyAll();
            this._save();
            this._render();
            this._pendingReload(next.v !== PRESET);
            this._say(next.v !== PRESET
              ? `${next.t}: görüntü ayarları uygulandı. Şehrin ayrıntısı için YENİDEN YÜKLE'ye bas.`
              : d.note);
            return;
          }
          this.applyAll();
          this._save();
          this._say(d.reload
            ? `${d.label}: dünya yeniden kurulunca geçerli olur (sayfayı yenile).`
            : (d.note || ''));
        });
      }
      this.grid.appendChild(cell);
    }
    this._say('');
  }

  open() {
    this.el.classList.remove('hidden');
    this._render();
  }

  close() {
    this.el.classList.add('hidden');
    this.game.settingsClosed?.();
  }

  get isOpen() { return !this.el.classList.contains('hidden'); }

  /** Pushes every live setting into the running game. */
  applyAll() {
    const g = this.game;
    const v = this.values;

    g.resScale = v.resScale;
    g.fpsTarget = v.fpsTarget;
    if (!v.fpsTarget) g._resAuto = 1;      // back to full when it is switched off
    g._applyPixelRatio();
    g.renderer.shadowMap.enabled = v.shadows > 0;
    if (g.skyEnv) g.skyEnv.setShadowQuality?.(v.shadows);

    if (g.terrain) g.terrain.radius = v.viewDistance;
    g.streamBudget = v.streamBudget;
    // the city is merged per tile, so the same setting decides how much of it
    // is submitted for drawing at all
    if (g.tiles) g.tiles.distance = [0, 850, 1300, 1900, 2600, 3600][v.viewDistance] ?? 1900;
    if (g.skyEnv) g.skyEnv.fogScale = v.fog;

    if (g.reflections) {
      g.reflections.setMode(['kapalı', 'gökyüzü', 'dinamik', 'keskin'][v.reflections] ?? 'gökyüzü');
      g.reflections.setIntensity(v.envLight);
    }

    g.post?.setLevel(v.bloom ?? 0);

    if (g.camera.far !== v.farClip) {
      g.camera.far = v.farClip;
      g.camera.updateProjectionMatrix();
    }
    g.setCulling?.(v.culling);

    if (g.audio) {
      g.audio.setLevels({
        master: v.volMaster,
        engine: v.volEngine,
        ambient: v.volAmbient,
        tyres: v.volTyres
      });
    }
    if (g.traffic) g.traffic.setDensity?.(v.traffic);
    if (g.props?.pedestrians) g.props.pedestrians.setDensity?.(v.pedestrians);
    if (g.effects) g.effects.setLevels?.(v.particles, v.skidMarks);

    document.getElementById('perf')?.classList.toggle('hidden', !v.fps);
    this._showHardware();
    g.clockScale = v.clockSpeed;
    g.shakeScale = v.camShake;
    g.useMph = !!v.units;

    // Turning wrecking off while you are watching your own car burn should
    // give it back rather than make you sit out the rest of the countdown.
    g.canWreck = !!v.wreck;
    if (!g.canWreck && g.vehicle?.dead && g.state === 'driving') g._reviveCar();
  }
}
