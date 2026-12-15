/** A soft paper-rustle for a page turn, made from filtered noise (no sound file to download). Only ever plays when the reader turned sound on. */
let ctx: AudioContext | null = null;

export function playPageTurn() {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx ??= new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    const dur = 0.32;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const t = i / data.length;
      // a quick rise and a long fade, like a sheet sliding over another
      const env = Math.min(1, t * 9) * Math.pow(1 - t, 2.2);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 2400;
    band.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.value = 0.16;
    source.connect(band).connect(gain).connect(ctx.destination);
    source.start();
  } catch {
    /* sound is a nicety: never let it break reading */
  }
}
