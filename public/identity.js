(function (global) {
  const UID_KEY = 'zb_uid';
  const NAME_KEY = 'zb_name';

  const DEFAULT_SETTINGS = {
    add: true,
    sub: true,
    mul: true,
    div: true,
    sq: false,
    cube: false,
    sqrt: false,
    cbrt: false,
    binom: false,
    subst: false,
    dts: false,
    duration: 120,
    subst_degree: 0,
    subst_mode: 0,
    add_left_min: 2,
    add_left_max: 100,
    add_right_min: 2,
    add_right_max: 100,
    mul_left_min: 2,
    mul_left_max: 12,
    mul_right_min: 2,
    mul_right_max: 100,
    sq_min: 2,
    sq_max: 12,
    cube_min: 2,
    cube_max: 12,
    sqrt_min: 2,
    sqrt_max: 12,
    cbrt_min: 2,
    cbrt_max: 12,
    binom_n_min: 2,
    binom_n_max: 12,
    binom_k_min: 1,
    binom_k_max: 3,
    subst_x_min: 1,
    subst_x_max: 10,
    subst_coef_min: 1,
    subst_coef_max: 10,
    dts_left_min: 10,
    dts_left_max: 30,
    dts_right_min: 10,
    dts_right_max: 30,
  };

  function defaultSettings() {
    return Object.assign({}, DEFAULT_SETTINGS);
  }

  function presets() {
    const base = defaultSettings();
    return {
      easy: Object.assign({}, base, {
        add_left_max: 20,
        add_right_max: 20,
        mul_left_max: 6,
        mul_right_max: 20,
      }),
      medium: Object.assign({}, base),
      hard: Object.assign({}, base, {
        add_left_max: 200,
        add_right_max: 200,
        mul_left_min: 3,
        mul_left_max: 20,
        mul_right_min: 3,
        mul_right_max: 200,
      }),
      expert: Object.assign({}, base, {
        add_left_max: 200,
        add_right_max: 200,
        mul_left_min: 3,
        mul_left_max: 20,
        mul_right_min: 3,
        mul_right_max: 200,
        sq: true,
        cube: true,
        sqrt: true,
        cbrt: true,
        binom: true,
        subst: true,
        dts: true,
      }),
    };
  }

  function getUid() {
    let value = null;
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('uid');
      if (fromUrl) {
        const clean = String(fromUrl)
          .replace(/[^A-Za-z0-9_-]/g, '')
          .slice(0, 64);
        if (clean) {
          localStorage.setItem(UID_KEY, clean);
          value = clean;
        }
      }
    } catch (e) {
      /* ignore */
    }
    try {
      value = value || localStorage.getItem(UID_KEY);
    } catch (e) {
      /* storage may be blocked */
    }
    if (!value) {
      value =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : 'u' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      try {
        localStorage.setItem(UID_KEY, value);
      } catch (e) {
        /* ignore */
      }
    }
    return String(value)
      .replace(/[^A-Za-z0-9_-]/g, '')
      .slice(0, 64);
  }

  function setUid(value) {
    const clean = String(value || '')
      .replace(/[^A-Za-z0-9_-]/g, '')
      .slice(0, 64);
    if (clean) {
      try {
        localStorage.setItem(UID_KEY, clean);
      } catch (e) {
        /* ignore */
      }
    }
    return clean;
  }

  function getName() {
    try {
      return localStorage.getItem(NAME_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function setName(name) {
    const clean = String(name || '')
      .replace(/[^\w \-'.]/g, '')
      .trim()
      .slice(0, 24);
    try {
      localStorage.setItem(NAME_KEY, clean);
    } catch (e) {
      /* ignore */
    }
    return clean;
  }

  function defaultName() {
    return 'Player' + Math.floor(1000 + Math.random() * 9000);
  }

  function ensureName() {
    let name = getName();
    if (!name) {
      name = defaultName();
      setName(name);
    }
    return name;
  }

  async function api(path, options) {
    try {
      const res = await fetch('/api' + path, options);
      if (!res.ok) {
        return null;
      }
      return await res.json();
    } catch (e) {
      return null;
    }
  }

  function connectSocket() {
    if (typeof global.io !== 'function') {
      return null;
    }
    try {
      return global.io({
        auth: { uid: getUid(), name: ensureName() },
      });
    } catch (e) {
      return null;
    }
  }

  global.Identity = {
    getUid: getUid,
    setUid: setUid,
    getName: getName,
    setName: setName,
    defaultName: defaultName,
    ensureName: ensureName,
    defaultSettings: defaultSettings,
    presets: presets,
    api: api,
    connectSocket: connectSocket,
  };
})(window);
