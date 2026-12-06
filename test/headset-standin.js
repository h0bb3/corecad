// A headset that is not there: enough of WebXR for three.js to hold a session on a page of a browser that
// has no headset, drawn with one eye to the page's own canvas. tools/e2e_headset.py puts this script into
// the page before the page's own, and plays the head and the hands through window.headset. It is a classic
// script, not a module: it has to be there before the page asks what the browser can show.
(() => {
  const THREE = 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js';
  let T = null,
    session = null,
    layer = null,
    next = null, // the frame the session was asked for
    clock = 1000,
    fov = 70; // of the one eye, upright, in degrees
  const listeners = {},
    fire = (type, more = {}) => (listeners[type] ?? []).slice().forEach((f) => f({ type, ...more })),
    pads = [0, 1].map(() => ({ buttons: Array.from({ length: 6 }, () => ({ pressed: false, touched: false, value: 0 })), axes: [0, 0, 0, 0], hapticActuators: [{ pulse() {} }] })),
    sources = ['left', 'right'].map((handedness, hand) => ({ handedness, targetRayMode: 'tracked-pointer', targetRaySpace: { hand }, gripSpace: null, gamepad: pads[hand], profiles: [] })),
    stands = { head: null, hands: [null, null] }; // where they are: matrices of the room

  /** Something at `from` that looks (a head) or points (a hand) at `to`. */
  const towards = (from, to) => new T.Matrix4().lookAt(new T.Vector3(...from), new T.Vector3(...to), new T.Vector3(0, 1, 0)).setPosition(...from);
  const frame = () => ({
    session,
    getViewerPose() {
      const p = new T.Vector3(),
        q = new T.Quaternion(),
        matrix = stands.head.toArray(),
        eye = new T.PerspectiveCamera(fov, layer.framebufferWidth / layer.framebufferHeight, session.renderState.depthNear, session.renderState.depthFar);
      stands.head.decompose(p, q, new T.Vector3());
      return { transform: { position: { x: p.x, y: p.y, z: p.z }, orientation: { x: q.x, y: q.y, z: q.z, w: q.w }, matrix }, views: [{ eye: 'none', transform: { matrix }, projectionMatrix: eye.projectionMatrix.toArray() }] };
    },
    getPose: (space) => (stands.hands[space.hand] ? { transform: { matrix: stands.hands[space.hand].toArray() } } : null),
  });

  // What three.js draws a session into: here the canvas itself.
  window.XRWebGLLayer = class {
    constructor(_, gl) {
      layer = this;
      this.framebuffer = null;
      this.framebufferWidth = gl.drawingBufferWidth;
      this.framebufferHeight = gl.drawingBufferHeight;
    }
    getViewport() {
      return { x: 0, y: 0, width: this.framebufferWidth, height: this.framebufferHeight };
    }
  };
  window.XRWebGLBinding = undefined; // not the layers of a newer WebXR: the one layer above
  for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) if (C) C.prototype.makeXRCompatible = async () => {};

  Object.defineProperty(navigator, 'xr', {
    configurable: true,
    value: {
      isSessionSupported: async (mode) => mode === 'immersive-vr',
      async requestSession(mode, init) {
        T ??= await import(THREE);
        stands.head ??= towards([0, 1.6, 0], [0, 1.3, -0.45]);
        session = {
          mode,
          init,
          renderState: { depthNear: 0.1, depthFar: 100 },
          environmentBlendMode: 'opaque',
          visibilityState: 'visible',
          enabledFeatures: [],
          inputSources: [],
          addEventListener: (type, f) => (listeners[type] ??= []).push(f),
          removeEventListener: (type, f) => (listeners[type] = (listeners[type] ?? []).filter((x) => x !== f)),
          updateRenderState(state) {
            Object.assign(this.renderState, state);
          },
          requestReferenceSpace: async () => ({}),
          requestAnimationFrame: (f) => ((next = f), 1),
          cancelAnimationFrame: () => (next = null),
          async end() {
            const ended = session;
            session = null;
            next = null;
            if (ended) fire('end');
          },
        };
        return session;
      },
    },
  });

  window.headset = {
    get on() {
      return !!session;
    },
    /** The head, or a hand (0: left, 1: right), at a place of the room, looking or pointing at another. */
    head: (from, to) => void (stands.head = towards(from, to)),
    hand(i, from, to) {
      const was = stands.hands[i];
      stands.hands[i] = towards(from, to);
      if (!was && session) fire('inputsourceschange', { added: [sources[i]], removed: [] });
    },
    /** One frame, `ms` after the last; `n` of them. */
    frame(ms = 20, n = 1) {
      for (let i = 0; i < n && session && next; i++) {
        const f = next;
        next = null;
        f((clock += ms), frame());
      }
    },
    /** A trigger or a grip, pressed or let go. */
    trigger: (i, down) => fire(down ? 'selectstart' : 'selectend', { inputSource: sources[i], frame: frame() }),
    grip: (i, down) => fire(down ? 'squeezestart' : 'squeezeend', { inputSource: sources[i], frame: frame() }),
    /** A button (3: the stick pressed, 4: A or X, 5: B or Y), and the stick pushed away (y: -1) or pulled (1), to
     *  the right (x: 1) or to the left (-1). */
    button: (i, n, down) => void (pads[i].buttons[n].pressed = down),
    stick: (i, y, x = 0) => void ((pads[i].axes[3] = y), (pads[i].axes[2] = x)),
    /** How wide the eye sees, in degrees: narrow, for a picture of the model from where the head is. */
    zoom: (degrees) => void (fov = degrees),
    /** The person takes the headset off. */
    end: () => session?.end(),
  };
})();
