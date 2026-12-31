import * as gameUi from "/games/corridor/board.js";
import { LOCAL_ROOM, LocalRoom } from "/local-room.js";

const PROFILE_KEY = "corridor-profile";
const INSTALL_HINT_KEY = "corridor-install-hint-hidden";
const OFFLINE_STATUS = "You are offline. The game goes on when you are back online.";

let socket = null;
let currentRoom = null;
let joinUrl = "";            // the server's link for this room, with localhost swapped for the network address
let latestState = null;
let pendingJoin = null;      // the create/join message to (re)send when the socket opens
let audioContext = null;     // made on first use, after the player has clicked something

// ----- storage (every access may throw in private windows) -----

function readStorage(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeStorage(key, value) {
  try { localStorage.setItem(key, value); } catch { /* not important */ }
}
function removeStorage(key) {
  try { localStorage.removeItem(key); } catch { /* not important */ }
}
function tokenKey(room) { return `corridor-token-${room}`; }
const safeStorage = { getItem: readStorage, setItem: writeStorage, removeItem: removeStorage };

// ----- profile -----

function loadProfile() {
  try {
    const saved = JSON.parse(readStorage(PROFILE_KEY) || "{}");
    playerName.value = saved.name || "";
    pawnColor.value = saved.color || randomColor();
    pawnImage.value = saved.image || "";
  } catch { /* ignore a broken saved profile */ }
}

function randomColor() {
  const hue = Math.floor(Math.random() * 360);
  const canvas = document.createElement("canvas").getContext("2d");
  canvas.fillStyle = `hsl(${hue} 70% 50%)`;
  return canvas.fillStyle;  // the browser converts it to #rrggbb
}

function currentProfile() {
  return { name: playerName.value.trim(), color: pawnColor.value, image: pawnImage.value.trim() };
}

function saveProfile() {
  writeStorage(PROFILE_KEY, JSON.stringify(currentProfile()));
  fillAvatar(profilePreview, currentProfile());
}

function fillAvatar(element, profile) {
  element.style.setProperty("--avatar-color", profile.color);
  element.replaceChildren();
  if (!profile.image) return;
  const img = document.createElement("img");
  img.src = profile.image;
  img.alt = "";
  img.onerror = () => img.remove();
  element.append(img);
}

// ----- connection -----

function connect(joinMessage) {
  pendingJoin = joinMessage;
  if (socket) socket.close();
  const isLocal = joinMessage.room === LOCAL_ROOM;
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  // The room code in the address lets the Cloudflare version route the socket to the room; Python ignores it.
  const roomQuery = joinMessage.room ? `?room=${encodeURIComponent(joinMessage.room)}` : "";
  const ws = isLocal ? new LocalRoom(safeStorage) : new WebSocket(`${scheme}://${location.host}/ws${roomQuery}`);
  socket = ws;
  let hasOpened = false;
  ws.onopen = () => {
    hasOpened = true;
    ws.send(JSON.stringify(pendingJoin));
  };
  ws.onmessage = (event) => {
    const isCurrentSocket = socket === ws;
    if (isCurrentSocket) handleMessage(JSON.parse(event.data));
  };
  ws.onclose = (event) => {
    const isCurrentSocket = socket === ws;
    const isInRoom = currentRoom !== null;
    if (!isCurrentSocket) return;
    if (!isInRoom) {
      if (!hasOpened) lobbyError.textContent = "Could not reach the server. Local mode still works.";
      return;
    }
    const wasReplacedByOtherTab = event.reason === "Opened in another tab";
    if (wasReplacedByOtherTab) {
      statusLine.textContent = "This game is open in another tab. Reload to play here.";
      return;
    }
    if (!navigator.onLine) {
      statusLine.textContent = OFFLINE_STATUS;  // the "online" event reconnects
      return;
    }
    statusLine.textContent = "Connection lost, reconnecting…";
    setTimeout(() => {
      if (socket === ws) reconnect();
    }, 1500);
  };
}

function reconnect() {
  connect({ type: "join", room: currentRoom, token: readStorage(tokenKey(currentRoom)), ...currentProfile() });
}

// ----- online and offline -----

/** Offline, only local mode can work, so it is switched on and locked until the network is back. */
function showConnectivity() {
  const isOffline = !navigator.onLine;
  if (isOffline) localMode.checked = true;
  localMode.disabled = isOffline;
  offlineNote.classList.toggle("hidden", !isOffline);
}

function wentOffline() {
  showConnectivity();
  const isInOnlineRoom = currentRoom !== null && currentRoom !== LOCAL_ROOM;
  if (isInOnlineRoom) statusLine.textContent = OFFLINE_STATUS;
}

/** A socket can look open after the network came back while it is dead, so always start a fresh one. */
function cameOnline() {
  showConnectivity();
  const isInOnlineRoom = currentRoom !== null && currentRoom !== LOCAL_ROOM;
  if (isInOnlineRoom) reconnect();
}

function handleMessage(message) {
  if (message.type === "joined") {
    currentRoom = message.room;
    joinUrl = message.join_url;
    writeStorage(tokenKey(message.room), message.token);
    history.replaceState(null, "", `?room=${message.room}`);
    lobby.classList.add("hidden");
    gameScreen.classList.remove("hidden");
    return;
  }
  if (message.type === "removed") {
    returnToLobby(message.message);
    return;
  }
  if (message.type === "error") {
    const isInRoom = currentRoom !== null;
    (isInRoom ? gameError : lobbyError).textContent = message.message;
    return;
  }
  if (message.type === "state") {
    const previousState = latestState;
    latestState = message;
    gameError.textContent = "";
    render();
    announceGameEnd(previousState, message);
  }
}

function send(message) {
  gameError.textContent = "";
  socket.send(JSON.stringify(message));
}

// ----- lobby actions -----

function createGame(playerCount) {
  lobbyError.textContent = "";
  if (localMode.checked) {
    connect({ type: "create", player_count: playerCount, room: LOCAL_ROOM });
    return;
  }
  saveProfile();
  connect({ type: "create", player_count: playerCount, ...currentProfile() });
}

function joinRoom(code) {
  const room = code.trim().toUpperCase();
  if (!room) {
    lobbyError.textContent = "Type a room code first.";
    return;
  }
  saveProfile();
  lobbyError.textContent = "";
  connect({ type: "join", room, token: readStorage(tokenKey(room)), ...currentProfile() });
}

function leaveRoom() {
  const isConnected = socket?.readyState === WebSocket.OPEN;
  if (isConnected) socket.send(JSON.stringify({ type: "leave" }));  // the server frees our seat and closes
  returnToLobby("");
}

function returnToLobby(reason) {
  if (currentRoom) removeStorage(tokenKey(currentRoom));
  currentRoom = null;
  latestState = null;
  socket = null;
  winDialog.close();
  history.replaceState(null, "", location.pathname);
  gameScreen.classList.add("hidden");
  lobby.classList.remove("hidden");
  joinFromLink.classList.add("hidden");
  lobbyError.textContent = reason;
}

function kickPlayer(seat) {
  const name = latestState.players[seat].name;
  if (confirm(`Remove ${name} from the room?`)) send({ type: "kick", seat });
}

function restartGame() {
  send({ type: "restart" });
}

function endRoom() {
  send({ type: "end_room" });
}

// ----- game end -----

/** In local mode the board always shows the seat whose turn it is, and nobody is "you". */
function isMe(state, seat) {
  return !state.local && seat === state.you;
}

function isOver(state) {
  return state?.game?.winner != null;  // covers a missing game and a game without winner
}

function announceGameEnd(previousState, state) {
  const hasJustEnded = isOver(state) && !isOver(previousState);
  if (!isOver(state)) winDialog.close();  // a new game started
  if (!hasJustEnded) return;
  const winner = state.players[state.game.winner];
  const isMyWin = isMe(state, state.game.winner);
  fillAvatar(winAvatar, winner);
  winTitle.textContent = isMyWin ? "You won! 🎉" : `${winner.name} won! 🏆`;
  winDialog.showModal();
  playEndSound(isMyWin || state.local);
}

function playEndSound(isWinner) {
  const victoryNotes = [523.25, 659.25, 783.99, 1046.5];  // C E G C, rising
  const defeatNotes = [783.99, 659.25, 523.25, 392.0];   // G E C G, falling
  const notes = isWinner ? victoryNotes : defeatNotes;
  try {
    audioContext ??= new AudioContext();
    audioContext.resume();
    const start = audioContext.currentTime;
    notes.forEach((frequency, index) => {
      const isLastNote = index === notes.length - 1;
      const noteStart = start + index * 0.15;
      const noteLength = isLastNote ? 0.8 : 0.3;
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, noteStart);
      gain.gain.exponentialRampToValueAtTime(0.3, noteStart + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + noteLength);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start(noteStart);
      oscillator.stop(noteStart + noteLength + 0.05);
    });
  } catch { /* no sound available, the popup is enough */ }
}

// ----- rendering -----

function render() {
  const state = latestState;
  const game = state.game;
  roomCode.textContent = state.room;
  shareLink.value = joinUrl;
  const seenFromSeat = state.local ? 0 : state.you;  // one shared screen, like a real board, does not turn
  board.style.setProperty("--rotation", gameUi.boardRotation(state.player_count, seenFromSeat));
  gameScreen.classList.toggle("local", Boolean(state.local));
  undoButton.disabled = !state.can_undo;
  leaveButton.textContent = state.local ? "End game" : "Leave room";
  const isGameOver = game !== null && game.winner !== null;
  const isHost = state.local || state.host === state.you;
  const isGameRunning = game !== null && !isGameOver;
  rematchButton.classList.toggle("hidden", !isGameOver);
  restartButton.classList.toggle("hidden", !(isHost && isGameRunning));
  endRoomButton.classList.toggle("hidden", !isHost);
  hostNote.classList.toggle("hidden", !isHost);
  board.classList.toggle("ended", isGameOver);
  statusLine.classList.toggle("ended", isGameOver);
  renderStatus(state);
  renderPlayers(state);
  gameUi.renderBoard(state, send);
}

function renderStatus(state) {
  const game = state.game;
  if (!game) {
    const missing = state.player_count - state.players.length;
    statusLine.textContent = `Waiting for ${missing} more player${missing === 1 ? "" : "s"}. Share the link!`;
    return;
  }
  if (game.winner !== null) {
    const winnerText = isMe(state, game.winner) ? "You won! 🎉" : `${state.players[game.winner].name} won! 🏆`;
    statusLine.textContent = `${winnerText} Game over.`;
    return;
  }
  const isMyTurn = isMe(state, game.current);
  statusLine.textContent = isMyTurn ? "Your turn" : `${state.players[game.current].name}'s turn`;
}

function renderPlayers(state) {
  const game = state.game;
  const rows = state.players.map((player, seat) => {
    const row = document.createElement("div");
    const isTheirTurn = game && game.winner === null && game.current === seat;
    const isWinner = game?.winner === seat;
    row.className = "player" + (isTheirTurn ? " turn" : "") + (isWinner ? " winner" : "") + (player.connected ? "" : " offline");

    const avatar = document.createElement("div");
    avatar.className = "avatar";
    fillAvatar(avatar, player);

    const info = document.createElement("div");
    const title = document.createElement("div");
    const isHostRow = !state.local && seat === state.host;
    const isMyRow = isMe(state, seat);
    title.textContent = (isWinner ? "🏆 " : "") + player.name + (isMyRow ? " (you)" : "") + (isHostRow ? " · host" : "") + (player.connected ? "" : " · offline");
    info.append(title);
    if (game) info.append(gameUi.playerCounter(game, seat, player.color));

    row.append(avatar, info);
    const canKick = !state.local && state.host === state.you && !isMyRow;
    if (canKick) {
      const kick = document.createElement("button");
      kick.className = "kick danger";
      kick.textContent = "Remove";
      kick.onclick = () => kickPlayer(seat);
      row.append(kick);
    }
    return row;
  });
  playerList.replaceChildren(...rows);
}

// ----- wiring -----

createTwoButton.onclick = () => createGame(2);
createThreeButton.onclick = () => createGame(3);
createFourButton.onclick = () => createGame(4);
joinButton.onclick = () => joinRoom(roomInput.value);
roomInput.onkeydown = (event) => { if (event.key === "Enter") joinRoom(roomInput.value); };
joinInvitedButton.onclick = () => joinRoom(invitedCode.textContent);
leaveButton.onclick = leaveRoom;
rematchButton.onclick = () => send({ type: "rematch" });
undoButton.onclick = () => send({ type: "undo" });
winRematchButton.onclick = () => send({ type: "rematch" });
winCloseButton.onclick = () => winDialog.close();
winDialog.onclick = (event) => { if (event.target === winDialog) winDialog.close(); };
restartButton.onclick = restartGame;
endRoomButton.onclick = endRoom;
copyButton.onclick = async () => {
  try {
    await navigator.clipboard.writeText(shareLink.value);
    copyButton.textContent = "Copied";
  } catch {
    shareLink.select();
    copyButton.textContent = "Press Ctrl+C";
  }
  setTimeout(() => { copyButton.textContent = "Copy"; }, 1500);
};
qrButton.onclick = () => {
  qrRoomCode.textContent = currentRoom;
  qrImage.src = `/qr.svg?room=${currentRoom}`;
  qrLink.textContent = joinUrl;
  qrDialog.showModal();
};
qrCloseButton.onclick = () => qrDialog.close();
qrDialog.onclick = (event) => { if (event.target === qrDialog) qrDialog.close(); };
rulesButton.onclick = () => {
  rulesDialog.showModal();
  rulesDialog.scrollTop = 0;  // showModal focuses the Close button, which scrolls to the bottom on small screens
};
rulesCloseButton.onclick = () => rulesDialog.close();
rulesDialog.onclick = (event) => { if (event.target === rulesDialog) rulesDialog.close(); };
for (const input of [playerName, pawnColor, pawnImage]) input.oninput = saveProfile;
installHintClose.onclick = () => {
  writeStorage(INSTALL_HINT_KEY, "yes");
  installHint.classList.add("hidden");
};
addEventListener("online", cameOnline);
addEventListener("offline", wentOffline);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");  // only on https and localhost

turnHint.textContent = gameUi.turnHint;
rulesText.innerHTML = gameUi.rulesHtml;
loadProfile();
fillAvatar(profilePreview, currentProfile());
showConnectivity();

// iPhones and iPads have no install prompt, so tell people how, until they install or hide the tip.
const isAppleTouchDevice = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isInstalled = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const hasHiddenHint = readStorage(INSTALL_HINT_KEY) !== null;
installHint.classList.toggle("hidden", !isAppleTouchDevice || isInstalled || hasHiddenHint);

const invitedRoom = new URLSearchParams(location.search).get("room");
if (invitedRoom) {
  const room = invitedRoom.toUpperCase();
  const hasSeatAlready = readStorage(tokenKey(room)) !== null;
  if (hasSeatAlready) {
    joinRoom(room);
  } else {
    invitedCode.textContent = room;
    roomInput.value = room;
    joinFromLink.classList.remove("hidden");
  }
}
