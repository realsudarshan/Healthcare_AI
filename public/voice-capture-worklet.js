/**
 * Averages microphone samples down to the target rate and posts them as 16-bit
 * PCM in chunks of about 80 ms.
 */
class VoiceCaptureProcessor extends globalThis.AudioWorkletProcessor {
  constructor(options) {
    super();
    const { targetSampleRate } = options.processorOptions;
    this.step = targetSampleRate / globalThis.sampleRate;
    this.position = 0;
    this.sum = 0;
    this.count = 0;
    this.chunk = new Int16Array(Math.round(targetSampleRate * 0.08));
    this.length = 0;
  }

  process(inputs) {
    const samples = inputs[0]?.[0];

    if (!samples) {
      return true;
    }

    for (const sample of samples) {
      this.sum += sample;
      this.count += 1;
      this.position += this.step;

      if (this.position >= 1) {
        this.position -= 1;
        const value = Math.max(-1, Math.min(1, this.sum / this.count));
        this.chunk[this.length] = value * 32_767;
        this.length += 1;
        this.sum = 0;
        this.count = 0;

        if (this.length === this.chunk.length) {
          this.port.postMessage(this.chunk.slice().buffer);
          this.length = 0;
        }
      }
    }

    return true;
  }
}

globalThis.registerProcessor("voice-capture", VoiceCaptureProcessor);
