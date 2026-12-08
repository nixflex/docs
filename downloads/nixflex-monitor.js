// Browser ES module. Install livekit-client in the app that imports this file.
import { Room, RoomEvent, Track, createLocalAudioTrack } from "livekit-client";

export function openMonitor(socketUrl, audioContainer, onEvent) {
  const socket = new WebSocket(socketUrl);
  const listenRoom = new Room();
  const pending = new Map();
  const elements = new Set();
  let playingSent = false;
  let listenMuted = false;
  let closed = false;
  let takeoverRoom;
  let mic;
  let currentAttempt;

  function clearRoom(room) {
    if (room) void room.disconnect();
  }

  function close() {
    if (closed) return;
    closed = true;
    for (const { reject } of pending.values()) reject(new Error("Socket closed"));
    pending.clear();
    elements.forEach(element => element.remove());
    elements.clear();
    mic?.stop();
    clearRoom(takeoverRoom);
    clearRoom(listenRoom);
    socket.close();
  }

  function attach(room, filter, isListen) {
    room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      if (closed || (!isListen && room !== takeoverRoom) || track.kind !== Track.Kind.Audio || !filter(publication, participant)) return;
      const element = track.attach();
      element.controls = true; // A user can press Play if autoplay is blocked.
      element.muted = isListen && listenMuted;
      element.dataset.monitorRoom = isListen ? "listen" : "takeover";
      if (isListen) element.addEventListener("playing", () => {
        if (playingSent || listenMuted || socket.readyState !== WebSocket.OPEN) return;
        socket.send(JSON.stringify({ action: "listen_playing", participantSid: room.localParticipant.sid }));
        playingSent = true;
      });
      elements.add(element);
      audioContainer.append(element);
    });
    room.on(RoomEvent.TrackUnsubscribed, track => {
      for (const element of track.detach()) {
        elements.delete(element);
        element.remove();
      }
    });
  }

  attach(listenRoom, () => true, true);
  socket.onclose = () => { close(); onEvent({ event: "closed" }); };
  socket.onerror = () => onEvent({ event: "socket_error" });
  socket.onmessage = async ({ data }) => {
    const message = JSON.parse(data);
    if (message.requestId) {
      pending.get(message.requestId)?.resolve(message);
      return;
    }
    onEvent(message);
    // All audio seats are taken. Offer the transcript: request a fresh {"mode":"text"} pass and open it.
    if (message.event === "error" && message.code === "audio_seats_full")
      onEvent({ event: "text_available", code: message.code, reason: message.reason });
    if (message.event === "connected" && message.livekit && !closed) {
      try {
        await listenRoom.connect(message.livekit.url, message.livekit.token);
        if (closed) clearRoom(listenRoom);
      } catch {
        onEvent({ event: "audio_unavailable" });
        close();
      }
    }
    if (["error", "taken_over", "call_ended"].includes(message.event)) close();
  };

  function control(action, attemptId, fields = {}) {
    if (socket.readyState !== WebSocket.OPEN || pending.size >= 8)
      return Promise.reject(new Error("Control connection unavailable"));
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const finish = callback => value => {
        clearTimeout(timer);
        pending.delete(requestId);
        callback(value);
      };
      const timer = setTimeout(() => finish(reject)(new Error("Reply unconfirmed")), 4000);
      pending.set(requestId, { resolve: finish(resolve), reject: finish(reject) });
      try {
        socket.send(JSON.stringify({ ...fields, action: "takeover_" + action, attemptId, requestId }));
      } catch (error) { finish(reject)(error); }
    });
  }

  function restoreListening() {
    currentAttempt = undefined;
    mic?.stop();
    mic = undefined;
    const temporaryRoom = takeoverRoom;
    takeoverRoom = undefined;
    clearRoom(temporaryRoom);
    listenMuted = false;
    for (const element of elements) {
      if (element.dataset.monitorRoom === "listen") element.muted = false;
      else {
        element.remove();
        elements.delete(element);
      }
    }
    if (!closed) onEvent({ event: "listening_restored" });
  }

  function endedBeforeHandover(reply) {
    return reply.aiStopped === false && ["ended", "ending"].includes(reply.phase);
  }

  async function takeoverStatus(attemptId) {
    const reply = await control("status", attemptId);
    // Status may still say "preparing" while an unacknowledged commit is in flight.
    if (!closed && currentAttempt === attemptId && endedBeforeHandover(reply)) restoreListening();
    return reply;
  }

  // Keep the attempt ID for status checks until the outcome is confirmed.
  async function takeOver(attemptId) {
    if (closed || currentAttempt) throw new Error("Another takeover is pending or the session is closed");
    currentAttempt = attemptId;
    try {
      mic = await createLocalAudioTrack(); // Permission first, before the prepare deadline.
      if (closed) throw new Error("Socket closed");
      const prep = await control("prepare", attemptId);
      if (!prep.ok) throw new Error(prep.reason || prep.code);
      const deadline = Date.now() + 20000;
      takeoverRoom = new Room();
      attach(takeoverRoom, (pub, p) => pub.trackName === "caller-audio" && p.identity === "bridge-" + prep.id, false);
      await takeoverRoom.connect(prep.url, prep.token);
      await takeoverRoom.localParticipant.publishTrack(mic, { source: Track.Source.Microphone });
      for (;;) {
        const state = await control("status", attemptId);
        if (!state.ok || state.phase !== "preparing" || Date.now() >= deadline)
          throw new Error("Microphone preparation ended");
        if (state.micReady) break;
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      await takeoverRoom.startAudio();
      listenMuted = true;
      for (const el of elements) if (el.dataset.monitorRoom === "listen") el.muted = true;
    } catch (error) {
      restoreListening();
      throw error;
    }
    // A lost commit ACK may already have stopped the AI. Preserve the mic and query status.
    let reply;
    try { reply = await control("commit", attemptId, { commandNo: 1 }); }
    catch { return takeoverStatus(attemptId); }
    if (closed) return reply;
    const refusedBeforeDispatch = ["takeover_disabled", "permission_unavailable", "invalid_control", "control_busy"];
    if (endedBeforeHandover(reply) || (reply.ok === false &&
        (reply.aiStopped === false || refusedBeforeDispatch.includes(reply.code)))) {
      restoreListening();
      return reply;
    }
    if (reply.aiStopped === true) return reply;
    return takeoverStatus(attemptId);
  }

  return { close, control, takeOver, takeoverStatus, startAudio: () => listenRoom.startAudio() };
}
