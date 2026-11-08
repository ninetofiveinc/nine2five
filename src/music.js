// The office, heard. Nothing is loaded: the whole bed is four oscillators, a filtered hiss and two
// delays, which is cheaper than a single audio file and never loops audibly because the only thing
// that repeats is the chord progression underneath.
//
// It is scored for the hour the page is set at - a slow major-seventh drift with the voices moving
// one step at a time, a room tone that could be the air handling, and the occasional high note that
// could be someone's terminal two desks over. Deliberately not corporate stock music: no drums, no
// swell, nothing that arrives. An office at five o'clock does not build to anything.

// Four chords, voiced so each part moves as little as possible between them. The smooth voice
// leading is what lets the loop run for an hour without announcing itself.
const PROG = [
  [53, 57, 60, 64], // Fmaj7
  [50, 57, 60, 65], // Dm7
  [50, 55, 58, 65], // Gm7
  [48, 55, 58, 65], // C7sus
];
const BASS = [41, 38, 43, 36];
const SPARKLE = [72, 74, 77, 79, 81]; // F pentatonic, up where a desk phone lives

const CHORD = 8.5;        // seconds a chord is held
const VOLUME = 0.16;      // the music bed, against a browser's 1.0
const ROOM_VOLUME = 0.8;  // the office over the top of it, on its own brighter path

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const KEY = 'nine2five.music';

export function createMusic() {
  let ctx = null;
  let master = null;
  let roomOut = null;
  let bed = null;         // room tone, running for as long as the music is
  let timer = 0;
  let step = 0;
  let on = false;
  try { on = localStorage.getItem(KEY) !== 'off'; } catch { /* private mode */ }

  const voiceBus = [];    // the delay inputs; every voice goes to these as well as straight through
  const sendTo = (node) => { node.connect(master); for (const d of voiceBus) node.connect(d); };

  function build() {
    ctx = new (window.AudioContext ?? window.webkitAudioContext)();

    master = ctx.createGain();
    master.gain.value = 0;                 // faded in by start(), so nothing ever stabs
    // Warm rather than bright: everything above the top of a Rhodes is somebody else's record.
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1700;
    tone.Q.value = 0.5;
    master.connect(tone).connect(ctx.destination);

    // The room gets its own way out, and it has to. The filter above exists to keep the chords
    // warm, but a keyboard click lives between 1.8 and 3.4 kHz - routing the office through a
    // 1.7 kHz lowpass removes the exact frequencies that make typing sound like typing. This bus
    // opens up to 7 kHz and carries its own level, so the room sits under the music instead of
    // being buried by it.
    roomOut = ctx.createGain();
    roomOut.gain.value = ROOM_VOLUME;
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = 7000;
    air.Q.value = 0.4;
    roomOut.connect(air).connect(ctx.destination);

    // Two delays at unrelated lengths, panned apart. Cheaper than a convolver and it does the one
    // job a room needs to do here, which is to stop the chords sounding like they are in your head.
    for (const [time, side] of [[0.37, -0.65], [0.53, 0.65]]) {
      const d = ctx.createDelay(1);
      d.delayTime.value = time;
      const fb = ctx.createGain();
      fb.gain.value = 0.32;
      const wet = ctx.createGain();
      wet.gain.value = 0.3;
      const pan = ctx.createStereoPanner();
      pan.pan.value = side;
      d.connect(fb).connect(d);
      d.connect(wet).connect(pan).connect(tone);
      voiceBus.push(d);
    }

    bed = roomTone();
  }

  /// Filtered noise, a few dB above nothing. It is the air handling, and it is what makes the
  /// silence between chords sound like a room rather than a muted tab.
  function roomTone() {
    const frames = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Brown-ish noise: integrating white noise tilts it down, which is what a building sounds like.
    let last = 0;
    for (let i = 0; i < frames; i++) {
      last = (last + Math.random() * 2 - 1) * 0.5;
      data[i] = last * 0.6;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 220;
    band.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.value = 0.06;
    src.connect(band).connect(g).connect(master);
    src.start();
    return src;
  }

  /// One sustained voice with a long way in and a longer way out, so chords cross-fade into each
  /// other instead of changing on a beat. Two oscillators a few cents apart to stop it sounding
  /// like a test tone.
  function voice(midi, at, hold, level, type = 'triangle') {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + hold * 0.38);
    g.gain.exponentialRampToValueAtTime(0.0001, at + hold);
    sendTo(g);

    for (const detune of [-5, 5]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = hz(midi);
      o.detune.value = detune;
      o.connect(g);
      o.start(at);
      o.stop(at + hold + 0.1);
      o.onended = () => o.disconnect();
    }
    setTimeout(() => g.disconnect(), (at - ctx.currentTime + hold + 0.3) * 1000);
  }

  // --- the room itself -------------------------------------------------------
  // An office is not quiet, and none of what makes it sound like one is musical. These are the
  // noises of people working: keys, pens, paper, a chair, a printer two desks over. All of it is
  // synthesised like the chords are, and all of it is placed somewhere in the room rather than in
  // your head - a sound that arrives dead centre and dry reads as a sample, not as a floor.

  let white = null;
  /// One second of white noise, reused by every transient below. Making a buffer per key press
  /// would allocate a few hundred kilobytes a minute for sounds that last 30 milliseconds.
  function noise() {
    if (!white) {
      white = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = white.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = white;
    src.loop = true;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;   // so repeats are never identical
    return src;
  }

  /// Everywhere in the room but the middle, and quieter the further off it is. The same pair of
  /// delays the chords use carries it, so a desk across the floor sounds like it is across a floor.
  function place(node, at, spread = 0.9) {
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime((Math.random() * 2 - 1) * spread, at);
    const far = ctx.createGain();
    far.gain.setValueAtTime(0.35 + Math.random() * 0.65, at);
    node.connect(pan).connect(far);
    far.connect(roomOut);                       // its own brighter path, not the music's filter
    for (const d of voiceBus) far.connect(d);   // but the same reflections, so it is the same room
    return far;
  }

  /// A burst of filtered noise with a shaped envelope: the one primitive everything here is made of.
  function hit(at, { freq, q = 1, type = 'bandpass', dur, level, attack = 0.001 }) {
    const src = noise();
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, at);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g);
    place(g, at);
    src.start(at);
    src.stop(at + dur + 0.02);
    src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); };
    return f;
  }

  /// One key. The click is the keycap and the thock underneath it is the board it is bolted to -
  /// without the low half it sounds like a cricket rather than a keyboard.
  function key(at, hard = false) {
    hit(at, { freq: 1800 + Math.random() * 1600, q: 1.6, dur: 0.025 + Math.random() * 0.02, level: hard ? 0.05 : 0.03 });
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150 + Math.random() * 40, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(hard ? 0.05 : 0.03, at + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
    o.connect(g);
    place(g, at);
    o.start(at);
    o.stop(at + 0.07);
    o.onended = () => { o.disconnect(); g.disconnect(); };
  }

  /// Somebody typing: a run of keys at a human rate, with the odd stumble, and a harder one at the
  /// end that is the return key. Nobody types at a metronome.
  function typing(at) {
    let t = at;
    const keys = 6 + Math.floor(Math.random() * 20);
    for (let i = 0; i < keys; i++) {
      key(t);
      t += 0.055 + Math.random() * 0.085;
      if (Math.random() < 0.12) t += 0.18 + Math.random() * 0.5;   // a pause to think
    }
    if (Math.random() < 0.6) key(t + 0.12, true);
  }

  /// A pen. Strokes rather than one scrape: the gaps are what make it writing.
  function writing(at) {
    let t = at;
    const strokes = 3 + Math.floor(Math.random() * 6);
    for (let i = 0; i < strokes; i++) {
      hit(t, { freq: 2600 + Math.random() * 2000, q: 0.7, dur: 0.09 + Math.random() * 0.16, level: 0.022, attack: 0.02 });
      t += 0.12 + Math.random() * 0.14;
    }
  }

  const paper = (at) => {
    for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) {
      hit(at + i * (0.1 + Math.random() * 0.12), { freq: 2200, q: 0.4, type: 'highpass', dur: 0.14, level: 0.03, attack: 0.01 });
    }
  };

  const mouse = (at) => hit(at, { freq: 4200, q: 2.5, dur: 0.012, level: 0.035 });

  /// A chair taking somebody's weight: low, slow, and bent, which is the part that reads as wood.
  function chair(at) {
    const f = hit(at, { freq: 520, q: 5, dur: 0.5 + Math.random() * 0.5, level: 0.028, attack: 0.08 });
    f.frequency.exponentialRampToValueAtTime(260 + Math.random() * 180, at + 0.6);
  }

  /// A printer two desks over. Rhythmic where everything else here is not, which is exactly why it
  /// reads as a machine.
  function printer(at) {
    const beats = 14 + Math.floor(Math.random() * 18);
    for (let i = 0; i < beats; i++) {
      hit(at + i * 0.055, { freq: 1100, q: 3, dur: 0.03, level: 0.018 });
    }
  }

  // --- the interface ---------------------------------------------------------
  // What a panel sounds like. Dry and centred, unlike the room: these come from the thing under
  // your hand, not from somewhere across the floor. Short enough that holding a button down or
  // clicking through a leaderboard never turns into a rattle.

  /// A soft wooden pop: a pitched blip with a click of noise on its front edge.
  function pop(at, { from, to, dur = 0.12, level = 0.09 }) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + dur * 0.7);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(roomOut);
    o.start(at);
    o.stop(at + dur + 0.02);
    o.onended = () => { o.disconnect(); g.disconnect(); };

    const n = noise();
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = to * 2.4;
    f.Q.value = 1.2;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(level * 0.5, at);
    ng.gain.exponentialRampToValueAtTime(0.0001, at + 0.03);
    n.connect(f).connect(ng).connect(roomOut);
    n.start(at);
    n.stop(at + 0.05);
    n.onended = () => { n.disconnect(); f.disconnect(); ng.disconnect(); };
  }

  // Up to open, down to close, and a small flat tick for picking a row. The direction is the whole
  // message: a panel that closed with the same sound it opened with tells you nothing.
  const UI = {
    open: () => pop(ctx.currentTime, { from: 330, to: 620, dur: 0.13 }),
    close: () => pop(ctx.currentTime, { from: 560, to: 260, dur: 0.11, level: 0.07 }),
    tick: () => pop(ctx.currentTime, { from: 760, to: 700, dur: 0.045, level: 0.05 }),
    // Spending is the one thing here that costs something, so it gets two notes and a longer tail.
    spend: () => {
      pop(ctx.currentTime, { from: 420, to: 560, dur: 0.1 });
      pop(ctx.currentTime + 0.09, { from: 560, to: 840, dur: 0.22, level: 0.08 });
    },
  };

  // Weighted so the floor sounds like people working rather than a sound-effects demo: typing is
  // most of it, the printer is rare enough to be an event.
  const ROOM = [
    [typing, 34], [writing, 16], [paper, 14], [mouse, 18], [chair, 12], [printer, 6],
  ];
  const TOTAL = ROOM.reduce((s, [, w]) => s + w, 0);
  let roomTimer = 0;
  let fired = 0;
  let uiFired = 0;
  let silencer = null;   // the media element that keeps iOS's audio session open

  function oneSound() {
    let roll = Math.random() * TOTAL;
    for (const [fn, w] of ROOM) {
      if ((roll -= w) <= 0) { fn(ctx.currentTime + 0.05); fired++; return; }
    }
  }

  /// Irregular gaps. A fixed interval would turn the room into a drum machine within a minute.
  function roomLoop() {
    oneSound();
    roomTimer = setTimeout(roomLoop, 700 + Math.random() * 2600);
  }

  /// A single struck note, high and short. Sparse on purpose: it is punctuation, not a melody.
  function sparkle(at) {
    const midi = SPARKLE[Math.floor(Math.random() * SPARKLE.length)];
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.05, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 3.4);
    sendTo(g);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = hz(midi);
    o.connect(g);
    o.start(at);
    o.stop(at + 3.5);
    o.onended = () => { o.disconnect(); g.disconnect(); };
  }

  function schedule() {
    const at = ctx.currentTime + 0.05;
    const chord = PROG[step % PROG.length];
    // Chords overlap by a third of their length, which is what makes the change inaudible.
    for (const n of chord) voice(n, at, CHORD * 1.35, 0.075);
    voice(BASS[step % BASS.length], at, CHORD * 1.35, 0.1, 'sine');
    // Roughly one chord in three, and never on the first - the room should settle before anything
    // happens in it.
    if (step > 0 && Math.random() < 0.34) sparkle(at + 1.5 + Math.random() * 4);
    step++;
  }

  /// iOS files a page's Web Audio under the "ambient" audio session, and the ring/silent switch
  /// mutes that - so on a phone that is on silent, which is how most phones are most of the time,
  /// none of this is audible however correct the graph is. A media element that is genuinely
  /// playing moves the session to "playback", which the switch does not touch. So the first
  /// gesture also starts a loop of silence through an <audio> tag, and everything else rides on
  /// the session it opens. A few hundred bytes, generated here rather than shipped as a file.
  function openTheSession() {
    if (silencer) return;
    const rate = 8000;
    const frames = 800;
    const buf = new ArrayBuffer(44 + frames * 2);
    const v = new DataView(buf);
    const ascii = (at, s) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
    ascii(0, 'RIFF');
    v.setUint32(4, 36 + frames * 2, true);
    ascii(8, 'WAVEfmt ');
    v.setUint32(16, 16, true);          // PCM header length
    v.setUint16(20, 1, true);           // format: PCM
    v.setUint16(22, 1, true);           // mono
    v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true);    // byte rate
    v.setUint16(32, 2, true);           // block align
    v.setUint16(34, 16, true);          // bits per sample
    ascii(36, 'data');
    v.setUint32(40, frames * 2, true);  // the samples themselves are already zero

    silencer = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })));
    silencer.loop = true;
    silencer.setAttribute('playsinline', '');
    // Not zero and not muted: some versions treat a silent element as one that is not playing, and
    // then never move the session at all.
    silencer.volume = 0.001;
    silencer.play().catch(() => { /* no gesture, or a browser that does not need this */ });
  }

  function start() {
    openTheSession();     // must happen inside the gesture, before anything else can be heard
    if (!ctx) build();
    ctx.resume();
    if (timer) return;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(VOLUME, ctx.currentTime + 4);   // walk in, do not arrive
    schedule();
    timer = setInterval(schedule, CHORD * 1000);
    // The room starts a beat later than the music, so the first thing you hear is the pad settling
    // rather than somebody hammering a keyboard at you.
    roomTimer = setTimeout(roomLoop, 2500);
  }

  function stop() {
    if (!ctx) return;
    clearInterval(timer);
    clearTimeout(roomTimer);
    timer = 0;
    roomTimer = 0;
    silencer?.pause();   // muting should also give the phone its audio session back
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.2);
  }

  // A tab nobody is looking at should not be making noise.
  addEventListener('visibilitychange', () => {
    if (!ctx || !on) return;
    if (document.hidden) ctx.suspend(); else ctx.resume();
  });

  return {
    /// Audio cannot start without a gesture, so this waits for the first one of any kind. Called
    /// once the office is up; if the visitor muted it last time, nothing happens.
    arm() {
      if (!on) return;
      const go = () => { removeEventListener('pointerdown', go); removeEventListener('keydown', go); start(); };
      addEventListener('pointerdown', go);
      addEventListener('keydown', go);
    },
    /// For headless checks: proves the graph was built, the context is running and chords are
    /// being scheduled. Reading it costs nothing and it is the only way to tell from outside that
    /// this is making a sound rather than quietly throwing.
    debug: () => ({
      state: ctx?.state ?? 'none',
      time: ctx?.currentTime ?? 0,
      gain: master?.gain.value ?? 0,
      chords: step,
      room: fired,
      ui: uiFired,
      on,
    }),
    /// Panels call this. Silent until the context exists and whenever the speaker is off, so a
    /// caller never has to ask whether sound is on - it just says what happened.
    ui(kind) {
      if (!on || !ctx || ctx.state !== 'running') return;
      UI[kind]?.();
      uiFired++;
    },
    toggle() {
      on = !on;
      try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
      if (on) start(); else stop();
      return on;
    },
    get on() { return on; },
  };
}
