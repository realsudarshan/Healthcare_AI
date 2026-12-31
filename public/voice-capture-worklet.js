const TAPS = 95;
const HALF = (TAPS - 1) / 2;

/** Windowed-sinc low-pass filter; `cutoff` is a fraction of the sample rate. */
function lowPass(cutoff) {
  const taps = new Float32Array(TAPS);
  let total = 0;
  for (let i = 0; i < TAPS; i += 1) {
    const x = i - HALF;
    const sinc =
      x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    taps[i] = sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (TAPS - 1)));
    total += taps[i];
  }
  return taps.map((tap) => tap / total);
}

/**
 * Resamples the microphone to the target rate and posts it as 16-bit PCM in
 * chunks of about 80 ms. Frequencies the target rate cannot hold are filtered
 * out first; otherwise they fold back as noise over the consonants.
 */
class VoiceCaptureProcessor extends globalThis.AudioWorkletProcessor {
  constructor(options) {
    super();
    const { targetSampleRate } = options.processorOptions;
    this.step = globalThis.sampleRate / targetSampleRate;
    this.taps =
      this.step > 1
        ? lowPass((targetSampleRate * 0.45) / globalThis.sampleRate)
        : null;
    // The samples before the current block that the filter still needs.
    this.history = new Float32Array(TAPS);
    this.position = 0;
    this.chunk = new Int16Array(Math.round(targetSampleRate * 0.08));
    this.length = 0;
  }

  /** Filtered value ending at `end`, an index into `samples`. */
  filter(samples, end) {
    if (!this.taps) {
      return samples[end];
    }
    let sum = 0;
    for (let i = 0; i < TAPS; i += 1) {
      sum += samples[end - i] * this.taps[i];
    }
    return sum;
  }

  process(inputs) {
    const block = inputs[0]?.[0];

    if (!block) {
      return true;
    }

    const samples = new Float32Array(TAPS + block.length);
    samples.set(this.history);
    samples.set(block, TAPS);

    while (this.position < block.length) {
      const whole = Math.floor(this.position);
      const fraction = this.position - whole;
      const end = TAPS - 1 + whole;
      let value = this.filter(samples, end);
      if (fraction > 0) {
        value =
          value * (1 - fraction) + this.filter(samples, end + 1) * fraction;
      }
      this.write(value);
      this.position += this.step;
    }

    this.position -= block.length;
    this.history = samples.slice(-TAPS);
    return true;
  }

  write(value) {
    this.chunk[this.length] = Math.max(-1, Math.min(1, value)) * 32_767;
    this.length += 1;

    if (this.length === this.chunk.length) {
      this.port.postMessage(this.chunk.slice().buffer);
      this.length = 0;
    }
  }
}

globalThis.registerProcessor("voice-capture", VoiceCaptureProcessor);
