import {
  buildVoiceSettings,
  VOICE_AGENT_URL,
  VOICE_IDLE_TIMEOUT_MS,
  VOICE_INPUT_SAMPLE_RATE,
  VOICE_MAX_SESSION_MS,
  VOICE_OUTPUT_SAMPLE_RATE,
  type VoiceHistoryMessage,
  type VoiceLanguage,
} from "./config";

export type VoiceStatus = "connecting" | "listening" | "thinking" | "speaking";

export type VoiceSessionOptions = {
  getToken: () => Promise<string>;
  history: VoiceHistoryMessage[];
  language: VoiceLanguage;
  /** Called once. `error` is set when the user did not end the session. */
  onEnd: (error?: string) => void;
  onFunctionCall: (
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal
  ) => Promise<unknown>;
  onReplyDone: () => void;
  onStatus: (status: VoiceStatus) => void;
  onText: (role: "user" | "assistant", text: string) => void;
  workletUrl: string;
};

type FunctionCall = {
  arguments: string;
  client_side: boolean;
  id: string;
  name: string;
  thought_signature?: string;
};

type ServerMessage = {
  content?: string;
  description?: string;
  functions?: FunctionCall[];
  role?: "user" | "assistant";
  type: string;
};

const CONNECT_TIMEOUT_MS = 15_000;
const CONNECTION_FAILED = "Could not connect to the voice assistant.";

function microphoneError(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") {
    return "Microphone access is blocked. Allow it in your browser settings to use voice.";
  }
  if (name === "NotFoundError") {
    return "No microphone was found.";
  }
  return "Could not start the microphone.";
}

/** One live conversation: microphone, agent socket and playback. */
export class VoiceSession {
  private readonly options: VoiceSessionOptions;
  private readonly calls = new Map<string, AbortController>();
  private readonly playing = new Set<AudioBufferSourceNode>();
  private context: AudioContext | null = null;
  private microphone: MediaStream | null = null;
  private socket: WebSocket | null = null;
  private ended = false;
  private ready = false;
  private muted = false;
  private replyDone = true;
  private playAt = 0;
  private leftover = new Uint8Array(0);
  private connectTimer?: ReturnType<typeof setTimeout>;
  private idleTimer?: ReturnType<typeof setTimeout>;
  private maxTimer?: ReturnType<typeof setTimeout>;

  constructor(options: VoiceSessionOptions) {
    this.options = options;
  }

  /** Must be called from a click so the browser allows audio playback. */
  async start() {
    this.options.onStatus("connecting");

    try {
      const context = new AudioContext();
      this.context = context;

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Voice needs a secure (HTTPS) connection.");
      }

      const microphone = await navigator.mediaDevices
        .getUserMedia({
          audio: {
            autoGainControl: true,
            echoCancellation: true,
            noiseSuppression: true,
          },
        })
        .catch((error: unknown) => {
          throw new Error(microphoneError(error));
        });

      // The user may have cancelled while the permission prompt was open.
      if (this.ended) {
        for (const track of microphone.getTracks()) {
          track.stop();
        }
        return;
      }

      this.microphone = microphone;
      this.setMuted(this.muted);
      await context.resume();
      await context.audioWorklet.addModule(this.options.workletUrl);

      // Requested last: the token expires after 30 seconds.
      const token = await this.options.getToken();

      if (!this.ended) {
        this.connect(context, microphone, token);
      }
    } catch (error) {
      this.end(error instanceof Error ? error.message : CONNECTION_FAILED);
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    for (const track of this.microphone?.getAudioTracks() ?? []) {
      track.enabled = !muted;
    }
  }

  /** Has the agent say something once it is not already talking. */
  say(message: string) {
    if (this.ready) {
      this.send({ behavior: "queue", message, type: "InjectAgentMessage" });
    }
  }

  end(error?: string) {
    if (this.ended) {
      return;
    }
    this.ended = true;
    this.ready = false;
    clearTimeout(this.connectTimer);
    clearTimeout(this.idleTimer);
    clearTimeout(this.maxTimer);
    for (const controller of this.calls.values()) {
      controller.abort();
    }
    this.calls.clear();
    this.stopPlayback();
    for (const track of this.microphone?.getTracks() ?? []) {
      track.stop();
    }
    this.socket?.close();
    this.context?.close().catch(() => undefined);
    this.options.onEnd(error);
  }

  private connect(
    context: AudioContext,
    microphone: MediaStream,
    token: string
  ) {
    const inputSampleRate = Math.min(
      VOICE_INPUT_SAMPLE_RATE,
      context.sampleRate
    );
    const socket = new WebSocket(VOICE_AGENT_URL, ["bearer", token]);
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    this.connectTimer = setTimeout(
      () => this.end(CONNECTION_FAILED),
      CONNECT_TIMEOUT_MS
    );

    const capture = new AudioWorkletNode(context, "voice-capture", {
      processorOptions: { targetSampleRate: inputSampleRate },
    });
    capture.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
      if (this.ready && socket.readyState === WebSocket.OPEN) {
        socket.send(data);
      }
    };
    context.createMediaStreamSource(microphone).connect(capture);
    // The worklet outputs silence; connecting it keeps it running.
    capture.connect(context.destination);

    socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
      if (this.ended) {
        return;
      }
      if (typeof data !== "string") {
        this.play(data);
        return;
      }
      const message = JSON.parse(data) as ServerMessage;
      if (message.type === "Welcome") {
        this.send(
          buildVoiceSettings({
            history: this.options.history,
            inputSampleRate,
            language: this.options.language,
          })
        );
        return;
      }
      this.handleMessage(message);
    };
    socket.onclose = () =>
      this.end(
        this.ready ? "The voice connection was lost." : CONNECTION_FAILED
      );
  }

  private send(message: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private handleMessage(message: ServerMessage) {
    switch (message.type) {
      case "SettingsApplied":
        clearTimeout(this.connectTimer);
        this.ready = true;
        this.maxTimer = setTimeout(
          () => this.end("The voice session reached its time limit."),
          VOICE_MAX_SESSION_MS
        );
        this.resetIdleTimer();
        this.options.onStatus("listening");
        break;
      case "UserStartedSpeaking":
        // Deepgram has stopped generating; drop what is still buffered here.
        this.stopPlayback();
        this.replyDone = true;
        this.resetIdleTimer();
        this.options.onStatus("listening");
        break;
      case "ConversationText":
        this.resetIdleTimer();
        if (message.role && message.content) {
          this.options.onText(message.role, message.content);
          if (message.role === "user") {
            this.options.onStatus("thinking");
          }
        }
        break;
      case "FunctionCallRequest":
        this.resetIdleTimer();
        this.options.onStatus("thinking");
        for (const call of message.functions ?? []) {
          if (call.client_side) {
            this.runFunction(call);
          }
        }
        break;
      case "FunctionCallCancelled":
        for (const { id } of message.functions ?? []) {
          this.calls.get(id)?.abort();
          this.calls.delete(id);
        }
        break;
      case "AgentAudioDone":
        this.replyDone = true;
        this.options.onReplyDone();
        this.updatePlaybackStatus();
        break;
      case "Error":
        console.error("Voice agent error:", message.description);
        this.end("The voice assistant ran into a problem.");
        break;
      case "Warning":
        console.warn("Voice agent warning:", message.description);
        break;
      default:
        break;
    }
  }

  private async runFunction(call: FunctionCall) {
    const controller = new AbortController();
    this.calls.set(call.id, controller);
    let result: unknown;

    try {
      result = await this.options.onFunctionCall(
        call.name,
        JSON.parse(call.arguments || "{}"),
        controller.signal
      );
    } catch (error) {
      result = {
        error: error instanceof Error ? error.message : "The action failed.",
      };
    }

    // A cancelled call must not be answered.
    if (controller.signal.aborted) {
      return;
    }
    this.calls.delete(call.id);
    this.send({
      content: JSON.stringify(result),
      id: call.id,
      name: call.name,
      ...(call.thought_signature
        ? { thought_signature: call.thought_signature }
        : {}),
      type: "FunctionCallResponse",
    });
  }

  private play(data: ArrayBuffer) {
    const { context } = this;
    if (!context) {
      return;
    }

    // Frames may split a 16-bit sample, so carry any odd byte forward.
    const incoming = new Uint8Array(data);
    const bytes = new Uint8Array(this.leftover.length + incoming.length);
    bytes.set(this.leftover);
    bytes.set(incoming, this.leftover.length);
    const sampleCount = Math.floor(bytes.length / 2);
    this.leftover = bytes.slice(sampleCount * 2);

    if (sampleCount === 0) {
      return;
    }

    const view = new DataView(bytes.buffer);
    const buffer = context.createBuffer(
      1,
      sampleCount,
      VOICE_OUTPUT_SAMPLE_RATE
    );
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      channel[i] = view.getInt16(i * 2, true) / 32_768;
    }

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => {
      this.playing.delete(source);
      this.updatePlaybackStatus();
    };
    this.playAt = Math.max(this.playAt, context.currentTime + 0.05);
    source.start(this.playAt);
    this.playAt += buffer.duration;

    if (this.playing.size === 0) {
      this.options.onStatus("speaking");
    }
    this.playing.add(source);
    this.replyDone = false;
  }

  private updatePlaybackStatus() {
    if (
      !this.ended &&
      this.replyDone &&
      this.playing.size === 0 &&
      this.calls.size === 0
    ) {
      this.options.onStatus("listening");
    }
  }

  private stopPlayback() {
    for (const source of this.playing) {
      source.onended = null;
      source.stop();
    }
    this.playing.clear();
    this.playAt = 0;
    this.leftover = new Uint8Array(0);
  }

  private resetIdleTimer() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(
      () => this.end("Voice ended because nobody was speaking."),
      VOICE_IDLE_TIMEOUT_MS
    );
  }
}
