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
  /** `isSwitch` marks a reconnect within a call, which has its own limit. */
  getToken: (isSwitch: boolean) => Promise<string>;
  history: VoiceHistoryMessage[];
  language: VoiceLanguage;
  noiseFilter: boolean;
  /** Called once. `error` is set when the user did not end the session. */
  onEnd: (error?: string) => void;
  onFunctionCall: (
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal
  ) => Promise<unknown>;
  /** Called when Deepgram has confirmed a new spoken language. */
  onLanguage: (language: VoiceLanguage) => void;
  onReplyDone: () => void;
  onStatus: (status: VoiceStatus) => void;
  onText: (role: "user" | "assistant", text: string) => void;
  /** Path the audio worklets are served from. */
  publicUrl: string;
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
  total_latency?: number;
  type: string;
};

const SWITCH_TIMEOUT_MS = 8000;
const HISTORY_LIMIT = 30;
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

function openMicrophone(filterNoise: boolean) {
  // voiceIsolation is not in TypeScript's DOM types yet. Browsers without it
  // ignore it.
  const audio: MediaTrackConstraints & { voiceIsolation?: boolean } = {
    // The gate tells people apart by loudness, which automatic gain hides.
    autoGainControl: !filterNoise,
    channelCount: 1,
    // Always on: it stops the agent hearing its own voice.
    echoCancellation: true,
    // Deepgram copes well with steady noise, but not with distorted speech.
    noiseSuppression: !filterNoise,
    ...(filterNoise ? { voiceIsolation: true } : {}),
  };
  return navigator.mediaDevices.getUserMedia({ audio });
}

function languageName(language: VoiceLanguage) {
  return language === "ne" ? "nepali" : "english";
}

/** Tells the agent, not the saved transcript, that the doctor chose this. */
function switchRecord(language: VoiceLanguage): VoiceHistoryMessage[] {
  return [
    {
      content: `(Pressed the language button) Listen for ${languageName(language)} from now on.`,
      role: "user",
    },
    {
      function_calls: [
        {
          arguments: JSON.stringify({ language: languageName(language) }),
          client_side: true,
          id: `switch_${crypto.randomUUID()}`,
          name: "switch_language",
          response: JSON.stringify({ status: "switched" }),
        },
      ],
    },
  ];
}

function stopTracks(stream: MediaStream | null) {
  for (const track of stream?.getTracks() ?? []) {
    track.stop();
  }
}

/** One live conversation: microphone, agent socket and playback. */
export class VoiceSession {
  private readonly options: VoiceSessionOptions;
  private readonly calls = new Map<string, AbortController>();
  private readonly playing = new Set<AudioBufferSourceNode>();
  private readonly history: VoiceHistoryMessage[];
  private language: VoiceLanguage;
  private switching = false;
  private capture: AudioWorkletNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private filter: AudioWorkletNode | null = null;
  private latency: Record<string, number> = {};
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
    this.history = [...options.history];
    this.language = options.language;
  }

  /** Must be called from a click so the browser allows audio playback. */
  async start() {
    this.options.onStatus("connecting");

    try {
      this.context = new AudioContext();

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Voice needs a secure (HTTPS) connection.");
      }

      const { noiseFilter } = this.options;
      const microphone = await openMicrophone(noiseFilter).catch(
        (error: unknown) => {
          throw new Error(microphoneError(error));
        }
      );

      // The user may have cancelled while the permission prompt was open.
      if (this.ended) {
        stopTracks(microphone);
        return;
      }
      this.microphone = microphone;

      const { context } = this;
      await context.resume();
      await Promise.all(
        ["voice-capture-worklet.js", "voice-gate-worklet.js"].map((file) =>
          context.audioWorklet.addModule(`${this.options.publicUrl}/${file}`)
        )
      );
      if (this.ended) {
        return;
      }

      const inputSampleRate = this.inputSampleRate(context);
      this.capture = new AudioWorkletNode(context, "voice-capture", {
        processorOptions: { targetSampleRate: inputSampleRate },
      });
      this.capture.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
        if (
          this.ready &&
          !this.switching &&
          this.socket?.readyState === WebSocket.OPEN
        ) {
          this.socket.send(data);
        }
      };
      // The worklet outputs silence; connecting it keeps it running.
      this.capture.connect(context.destination);

      this.attachMicrophone(context, microphone, noiseFilter);

      // Requested last: the token expires after 30 seconds.
      const token = await this.options.getToken(false);

      if (!this.ended) {
        this.connectTimer = setTimeout(
          () => this.end(CONNECTION_FAILED),
          CONNECT_TIMEOUT_MS
        );
        this.openSocket(token, this.language, this.history, () => {
          clearTimeout(this.connectTimer);
          this.ready = true;
          this.maxTimer = setTimeout(
            () => this.end("The voice session reached its time limit."),
            VOICE_MAX_SESSION_MS
          );
          this.resetIdleTimer();
          this.options.onStatus("listening");
        });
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

  /** Swaps the microphone processing. Returns false if nothing changed. */
  async setNoiseFilter(enabled: boolean) {
    const { context } = this;
    if (!context || !this.ready || this.ended) {
      return false;
    }

    let microphone: MediaStream | null = null;
    try {
      microphone = await openMicrophone(enabled);
      if (this.ended) {
        stopTracks(microphone);
        return false;
      }
      this.attachMicrophone(context, microphone, enabled);
      return true;
    } catch (error) {
      console.warn("Voice noise filter change failed:", error);
      stopTracks(microphone);
      return false;
    }
  }

  /**
   * Changes the language being listened for. Returns false, with the previous
   * language still active, if a new connection does not open in time.
   */
  async setLanguage(language: VoiceLanguage) {
    if (!this.ready || this.switching || this.ended) {
      return false;
    }
    if (language === this.language) {
      return true;
    }

    this.switching = true;
    this.resetIdleTimer();
    this.options.onStatus("connecting");
    try {
      // Not UpdateListen: Deepgram checks the token again for it and ends the
      // call if it has expired. Nova-3 also takes keyterms only at the start.
      await this.reconnect(language);
      if (this.ended) {
        return false;
      }
      this.language = language;
      for (const entry of switchRecord(language)) {
        this.remember(entry);
      }
      this.options.onLanguage(language);
      return true;
    } catch (error) {
      console.warn("Voice language change failed:", error);
      return false;
    } finally {
      this.switching = false;
      if (!this.ended) {
        this.options.onStatus("listening");
      }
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
    stopTracks(this.microphone);
    this.socket?.close();
    this.context?.close().catch(() => undefined);
    this.options.onEnd(error);
  }

  private inputSampleRate(context: AudioContext) {
    return Math.min(VOICE_INPUT_SAMPLE_RATE, context.sampleRate);
  }

  private attachMicrophone(
    context: AudioContext,
    microphone: MediaStream,
    filterNoise: boolean
  ) {
    const { capture } = this;
    if (!capture) {
      return;
    }
    const source = context.createMediaStreamSource(microphone);

    this.source?.disconnect();
    this.filter?.disconnect();
    if (this.microphone !== microphone) {
      stopTracks(this.microphone);
    }

    this.filter = filterNoise
      ? new AudioWorkletNode(context, "voice-gate")
      : null;
    if (this.filter) {
      source.connect(this.filter).connect(capture);
    } else {
      source.connect(capture);
    }
    this.source = source;
    this.microphone = microphone;
    this.setMuted(this.muted);
  }

  /** Opens an agent socket; it becomes the live one once settings apply. */
  private openSocket(
    token: string,
    language: VoiceLanguage,
    history: VoiceHistoryMessage[],
    onReady: () => void,
    onFailed: () => void = () => this.end(CONNECTION_FAILED)
  ) {
    const { context } = this;
    const socket = new WebSocket(VOICE_AGENT_URL, ["bearer", token]);
    socket.binaryType = "arraybuffer";
    let hasOpened = false;

    socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
      const isLive = this.socket === socket;
      if (this.ended || !context) {
        socket.close();
        return;
      }
      if (typeof data !== "string") {
        if (isLive) {
          this.play(data);
        }
        return;
      }
      const message = JSON.parse(data) as ServerMessage;
      if (message.type === "Welcome") {
        socket.send(
          JSON.stringify(
            buildVoiceSettings({
              history,
              inputSampleRate: this.inputSampleRate(context),
              language,
            })
          )
        );
      } else if (message.type === "SettingsApplied") {
        hasOpened = true;
        this.socket = socket;
        onReady();
      } else if (isLive) {
        this.handleMessage(message);
      } else if (message.type === "Error") {
        console.error("Voice agent error:", message.description);
        socket.close();
      }
    };
    socket.onclose = () => {
      if (this.socket === socket) {
        this.end("The voice connection was lost.");
      } else if (!hasOpened) {
        // A socket that was live and then replaced closes without effect.
        onFailed();
      }
    };
    return socket;
  }

  /** Moves the call to a new socket, keeping the old one if that fails. */
  private async reconnect(language: VoiceLanguage) {
    const token = await this.options.getToken(true);
    if (this.ended) {
      return;
    }
    const previous = this.socket;
    // Without a record of the change, the agent later denies it happened.
    const history = [...this.history, ...switchRecord(language)];

    await new Promise<void>((resolve, reject) => {
      const fail = () => {
        clearTimeout(timer);
        reject(new Error("Could not open a new voice connection."));
      };
      const socket = this.openSocket(
        token,
        language,
        history,
        () => {
          clearTimeout(timer);
          resolve();
        },
        fail
      );
      const timer = setTimeout(() => {
        // Closing it here also stops a late reply from taking over the call.
        socket.onmessage = null;
        socket.close();
        fail();
      }, SWITCH_TIMEOUT_MS);
    });

    // Answers to the old connection's function calls have nowhere to go.
    for (const controller of this.calls.values()) {
      controller.abort();
    }
    this.calls.clear();
    this.stopPlayback();
    this.replyDone = true;
    previous?.close();
  }

  /** Kept so a new connection can continue the same conversation. */
  private remember(entry: VoiceHistoryMessage) {
    this.history.push(entry);
    if (this.history.length > HISTORY_LIMIT) {
      this.history.shift();
    }
  }

  /** Development only. Timings, never what was said. */
  private logLatency({ type: _, ...fields }: ServerMessage) {
    if (process.env.NODE_ENV !== "development") {
      return;
    }
    Object.assign(this.latency, fields);
    if (fields.total_latency !== undefined) {
      console.info("Voice latency (seconds):", this.latency);
      this.latency = {};
    }
  }

  private send(message: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private handleMessage(message: ServerMessage) {
    switch (message.type) {
      case "LatencyReport":
        this.logLatency(message);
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
          this.remember({ content: message.content, role: message.role });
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
    const content = JSON.stringify(result);
    if (call.name !== "switch_language") {
      // setLanguage records switches itself.
      this.remember({
        function_calls: [
          {
            arguments: call.arguments,
            client_side: true,
            id: call.id,
            name: call.name,
            response: content,
          },
        ],
      });
    }
    this.send({
      content,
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
