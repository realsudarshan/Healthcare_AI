const FRAME_SECONDS = 0.01;
/** Speech this far below the main speaker counts as somebody further away. */
const OPEN_BELOW_DB = 9;
const CLOSE_BELOW_DB = 13;
/** Keeps word endings and the short pauses inside a sentence. */
const HOLD_FRAMES = 25;
/** Audio is delayed by this much so the first sound of a word is not cut. */
const LOOKAHEAD_FRAMES = 4;
const QUIETEST_SPEAKER_DB = -50;
/** Lets the doctor move away from the microphone without being shut out. */
const SPEAKER_DECAY_DB = 0.2 * FRAME_SECONDS;
const SPEAKER_ATTACK = 0.08;
const GAIN_STEP = 0.004;

/**
 * Passes the person nearest the microphone and silences quieter voices. The
 * microphone's automatic gain must be off, or it lifts those voices to match.
 */
class VoiceGateProcessor extends globalThis.AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = Math.round(globalThis.sampleRate * FRAME_SECONDS);
    this.delay = new Float32Array(this.frame * LOOKAHEAD_FRAMES);
    this.index = 0;
    this.energy = 0;
    this.count = 0;
    this.speaker = QUIETEST_SPEAKER_DB;
    this.hold = 0;
    this.gain = 0;
  }

  measure() {
    const level = 10 * Math.log10(this.energy / this.count + 1e-12);
    this.energy = 0;
    this.count = 0;

    if (level > this.speaker) {
      // Gradual, so a cough or a slammed door does not reset the level.
      this.speaker += (level - this.speaker) * SPEAKER_ATTACK;
    } else {
      this.speaker = Math.max(
        QUIETEST_SPEAKER_DB,
        this.speaker - SPEAKER_DECAY_DB
      );
    }

    const isOpen = this.hold > 0;
    const margin = isOpen ? CLOSE_BELOW_DB : OPEN_BELOW_DB;
    if (level > this.speaker - margin) {
      this.hold = HOLD_FRAMES;
    } else if (isOpen) {
      this.hold -= 1;
    }
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    const output = outputs[0]?.[0];

    if (!(input && output)) {
      return true;
    }

    for (let i = 0; i < input.length; i += 1) {
      this.energy += input[i] * input[i];
      this.count += 1;
      if (this.count === this.frame) {
        this.measure();
      }
      const target = this.hold > 0 ? 1 : 0;
      this.gain += Math.max(
        -GAIN_STEP,
        Math.min(GAIN_STEP, target - this.gain)
      );
      output[i] = this.delay[this.index] * this.gain;
      this.delay[this.index] = input[i];
      this.index = (this.index + 1) % this.delay.length;
    }
    return true;
  }
}

globalThis.registerProcessor("voice-gate", VoiceGateProcessor);
