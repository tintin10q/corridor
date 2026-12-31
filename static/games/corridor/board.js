/**
 * The Corridor board in the page. page.js does everything around it and calls the exports below;
 * another game supplies the same ones.
 */

const ROTATION_BY_SEAT = { 2: ["0deg", "180deg"], 3: ["0deg", "-90deg", "180deg"], 4: ["0deg", "-90deg", "180deg", "90deg"] };
const canHover = matchMedia("(hover: hover)").matches;

let selectedWallKey = null;  // touch devices: first tap previews, second tap places

export function boardRotation(playerCount, seat) {
  return ROTATION_BY_SEAT[playerCount][seat];
}

export const turnHint = "Click a highlighted square to move. Hover the gaps between squares and click to place a wall. On a phone, tap a gap once to preview and again to place.";

export const rulesHtml = `
  <h3>Goal</h3>
  <p>Be the first to get your pawn to any square on the opposite side of the board. Your goal side is marked in your colour.</p>
  <h3>Your turn</h3>
  <p>On your turn you do one of two things: move your pawn, or place a wall. When you have no walls left you must move.</p>
  <h3>Moving</h3>
  <ul>
    <li>Move one square up, down, left or right. You cannot move through a wall.</li>
    <li>If another pawn stands right next to you, you may jump over it.</li>
    <li>If a wall, the board edge or another pawn is behind that pawn, you may jump diagonally to the square beside it instead.</li>
    <li>You can never jump over more than one pawn.</li>
  </ul>
  <h3>Walls</h3>
  <ul>
    <li>A wall is two squares long and goes in the gap between squares.</li>
    <li>Walls cannot overlap or cross each other, and once placed they stay.</li>
    <li>A wall may never cut off any player's last path to their goal side.</li>
    <li>Walls per player: 10 with 2 players, 7 with 3 players, 5 with 4 players.</li>
  </ul>
  <h3>3 players</h3>
  <p>The official rules have no 3-player game. Here it is a house rule: the 4-player rules with one seat left empty, and 7 walls each.</p>
`;

function wallKey(wall) { return `${wall.row},${wall.col},${wall.orientation}`; }

/** What a player has left, shown under their name: their walls. */
export function playerCounter(game, seat, color) {
  const left = game.walls_left[seat];
  const total = game.walls_per_player;
  const pips = document.createElement("div");
  pips.className = "wall-pips";
  pips.style.setProperty("--wall-color", color);
  pips.title = `${left} walls left`;
  for (let i = 0; i < total; i++) {
    const pip = document.createElement("span");
    if (i >= left) pip.className = "used";
    pips.append(pip);
  }
  return pips;
}

function goalShadow(row, col, game, players) {
  const shadows = [];
  game.goals.forEach((goal, seat) => {
    const value = goal.axis === 0 ? row : col;
    if (value !== goal.value) return;
    const color = players[seat].color;
    const size = "4px";
    if (goal.axis === 0 && goal.value === 0) shadows.push(`inset 0 ${size} 0 ${color}`);
    if (goal.axis === 0 && goal.value === 8) shadows.push(`inset 0 -${size} 0 ${color}`);
    if (goal.axis === 1 && goal.value === 0) shadows.push(`inset ${size} 0 0 ${color}`);
    if (goal.axis === 1 && goal.value === 8) shadows.push(`inset -${size} 0 0 ${color}`);
  });
  return shadows.join(", ");
}

/** Draw the position into #board. Clicks on it send moves. */
export function renderBoard(state, send) {
  const redraw = () => renderBoard(state, send);
  const game = state.game;
  const players = state.players;
  const legalMoves = new Set((game?.legal_moves || []).map(([r, c]) => `${r},${c}`));
  const legalWalls = new Set((game?.legal_walls || []).map(wallKey));
  const myColor = players[state.you]?.color || "#000";
  const parts = [];

  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 9; col++) {
      const cell = document.createElement("div");
      cell.className = "cell";
      cell.style.gridRow = 2 * row + 1;
      cell.style.gridColumn = 2 * col + 1;
      if (game) cell.style.boxShadow = goalShadow(row, col, game, players);
      if (legalMoves.has(`${row},${col}`)) {
        cell.classList.add("legal");
        cell.style.setProperty("--move-color", myColor);
        cell.onclick = () => send({ type: "move", row, col });
      }
      parts.push(cell);
    }
  }

  (game?.pawns || []).forEach(([row, col], seat) => {
    const pawn = document.createElement("div");
    pawn.className = "pawn";
    if (seat === game.winner) pawn.classList.add("winner");
    pawn.style.setProperty("--pawn-color", players[seat].color);
    if (players[seat].image) {
      const img = document.createElement("img");
      img.src = players[seat].image;
      img.alt = players[seat].name;
      img.onerror = () => img.remove();
      pawn.append(img);
    }
    pawn.title = players[seat].name;
    parts[row * 9 + col].append(pawn);
  });

  const canPlaceWalls = legalWalls.size > 0;
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 9; col++) {
      const isAboveLastRow = row < 8;
      const isLeftOfLastCol = col < 8;
      if (isAboveLastRow) {
        parts.push(groove(2 * row + 2, 2 * col + 1, { row, col: Math.min(col, 7), orientation: "h" }, legalWalls, canPlaceWalls, myColor, send, redraw));
      }
      if (isLeftOfLastCol) {
        parts.push(groove(2 * row + 1, 2 * col + 2, { row: Math.min(row, 7), col, orientation: "v" }, legalWalls, canPlaceWalls, myColor, send, redraw));
      }
    }
  }

  for (const wall of game?.walls || []) parts.push(wallElement(wall, "", players[wall.player].color));
  if (selectedWallKey && !legalWalls.has(selectedWallKey)) selectedWallKey = null;
  if (selectedWallKey) {
    const [row, col, orientation] = selectedWallKey.split(",");
    parts.push(wallElement({ row: +row, col: +col, orientation }, "preview", myColor));
  }
  board.replaceChildren(...parts);
}

function wallElement(wall, extraClass = "", color = null) {
  const element = document.createElement("div");
  element.className = `wall ${extraClass}`;
  if (color) element.style.setProperty("--wall-color", color);
  if (wall.orientation === "h") {
    element.style.gridRow = 2 * wall.row + 2;
    element.style.gridColumn = `${2 * wall.col + 1} / span 3`;
  } else {
    element.style.gridColumn = 2 * wall.col + 2;
    element.style.gridRow = `${2 * wall.row + 1} / span 3`;
  }
  return element;
}

function groove(gridRow, gridColumn, wall, legalWalls, canPlaceWalls, myColor, send, redraw) {
  const element = document.createElement("div");
  element.className = "groove";
  element.style.gridRow = gridRow;
  element.style.gridColumn = gridColumn;
  if (!canPlaceWalls) return element;

  const key = wallKey(wall);
  const isLegal = legalWalls.has(key);
  element.classList.add("active");
  let preview = null;
  element.onmouseenter = () => {
    if (!canHover) return;
    preview = wallElement(wall, isLegal ? "preview" : "preview invalid", myColor);
    board.append(preview);
  };
  element.onmouseleave = () => {
    preview?.remove();
    preview = null;
  };
  element.onclick = () => {
    if (!isLegal) return;
    const isConfirmingTap = canHover || selectedWallKey === key;
    if (isConfirmingTap) {
      selectedWallKey = null;
      send({ type: "wall", ...wall });
      return;
    }
    selectedWallKey = key;
    redraw();
  };
  return element;
}
