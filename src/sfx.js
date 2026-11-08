// One line between a panel and the speaker.
//
// The panels have no business knowing about an AudioContext, and threading a callback through four
// constructors to say "a sheet opened" is more plumbing than the message is worth. This holds the
// handler main.js installs and does nothing at all until it is installed - so a panel can call it
// at module load, in a test, or with the sound off, and never has to ask first.
let play = () => {};

export const setSfx = (fn) => { play = fn; };

/// 'open' | 'close' | 'tick' | 'spend'
export const sfx = (kind) => play(kind);
