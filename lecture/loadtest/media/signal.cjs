// One second of synthetic, non-musical, speech-band noise. No microphone or files.
const Opus = require('opusscript');
const encoder = new Opus(48000, 1, Opus.Application.VOIP);
encoder.setBitrate(32000);
encoder.encoderCTL(4006, 0); // constant bitrate
let seed = 7, sample = 0;
const frames = [];
for (let j = 0; j < 50; j++) {
  const pcm = Buffer.alloc(1920);
  for (let i=0;i<960;i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    sample = sample * 0.87 + 0.13 * (seed / 2**32 - 0.5);
    pcm.writeInt16LE(Math.round(sample * 30000), i*2);
  }
  const encoded = encoder.encode(pcm,960);
  if (encoded.length !== 80 || encoder.decode(encoded).length !== 1920) throw Error('Unexpected Opus frame');
  frames.push(encoded.toString('base64'));
}
encoder.delete();
process.stdout.write(JSON.stringify(frames));
