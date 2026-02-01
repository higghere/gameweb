const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const bodyParser = require('body-parser');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

const PORT = process.env.PORT || 3000;

// 🔐 Hardcoded user database
const USERS = {
  "Ritwik": "A1123456789z",
  "Myukh21": "ItsMeMario",
  "Vanish": "Banished",
  "Rudy": "HorseyBoii2",
  "Orion": "StylusMeriKamai",
  "Kelp": "AmericanArmy",
  "Hima": "ProphetAmI",
  "Ansh": "FootballforLIfe",
  "Ayush": "yush.ai",
  "Vihaan": "Wuhan",
  "abd": "abd",
  "Harsh": "Feastables"
};

// Middleware
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public file')));
app.use(express.static(__dirname)); // Serve files from root directory

// Serve index.html at root route
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// 🔐 Auth route
app.post('/auth', (req, res) => {
  const { username, password } = req.body;
  if (USERS[username] && USERS[username] === password) {
    res.json({ success: true });
  } else {
    res.json({ success: false, message: 'Invalid username or password' });
  }
});

// Game state
const players = new Map();
const bullets = new Map();

const GAME_CONFIG = {
  WORLD_WIDTH: 1600,
  WORLD_HEIGHT: 1200,
  PLAYER_SPEED: 5,
  BULLET_SPEED: 12,
  BULLET_LIFETIME: 2000,
  PLAYER_HEALTH: 100,
  RESPAWN_TIME: 3000,
  TICK_RATE: 60,
  TILE_SIZE: 32,
  GRAVITY: 0.5,
  JUMP_FORCE: -12,
  MAX_FALL_SPEED: 15,
  DASH_FORCE: 15,
  DASH_COOLDOWN: 3000,
  GRENADE_COOLDOWN: 5000,
  SHIELD_DURATION: 3000,
  SHIELD_COOLDOWN: 8000
};

// World map with 4 tile types
const WORLD_MAP = generateWorldMap();

function generateWorldMap() {
  const mapWidth = Math.floor(GAME_CONFIG.WORLD_WIDTH / GAME_CONFIG.TILE_SIZE);
  const mapHeight = Math.floor(GAME_CONFIG.WORLD_HEIGHT / GAME_CONFIG.TILE_SIZE);
  const map = [];
  
  for (let y = 0; y < mapHeight; y++) {
    map[y] = [];
    for (let x = 0; x < mapWidth; x++) {
      // Border walls
      if (x === 0 || x === mapWidth - 1 || y === 0 || y === mapHeight - 1) {
        map[y][x] = 1; // Wall
      }
      // Some random walls and features
      else if (Math.random() < 0.08) {
        map[y][x] = 1; // Wall
      }
      else if (Math.random() < 0.15) {
        map[y][x] = 2; // Grass
      }
      else if (Math.random() < 0.1) {
        map[y][x] = 3; // Dirt
      }
      else if (Math.random() < 0.05) {
        map[y][x] = 4; // Water
      }
      else {
        map[y][x] = 0; // Floor
      }
    }
  }
  return map;
}

// Tile types
const TILE_TYPES = {
  0: { solid: false, name: 'Floor' },
  1: { solid: true, name: 'Wall' },
  2: { solid: false, name: 'Grass' },
  3: { solid: false, name: 'Dirt' },
  4: { solid: false, name: 'Water' }
};

// Utility functions
function generateId() {
  return Math.random().toString(36).substr(2, 9);
}

function distance(p1, p2) {
  return Math.sqrt((p1.x - p2.x) ** 2 + (p1.y - p2.y) ** 2);
}

function checkCollision(a, b, radius = 25) {
  return distance(a, b) < radius;
}

function getRandomSpawn() {
  let x, y;
  do {
    x = Math.random() * (GAME_CONFIG.WORLD_WIDTH - 100) + 50;
    y = Math.random() * (GAME_CONFIG.WORLD_HEIGHT - 100) + 50;
  } while (!canMoveToPosition(x, y));
  
  return { x, y };
}

function canMoveToPosition(x, y) {
  const tileX = Math.floor(x / GAME_CONFIG.TILE_SIZE);
  const tileY = Math.floor(y / GAME_CONFIG.TILE_SIZE);
  
  if (WORLD_MAP[tileY] && WORLD_MAP[tileY][tileX] !== undefined) {
    const tileType = WORLD_MAP[tileY][tileX];
    return !TILE_TYPES[tileType].solid;
  }
  return false;
}

// 🚀 Game Socket Logic
io.on('connection', (socket) => {
  console.log(`[+] Player connected: ${socket.id}`);

  socket.on('join game', (name) => {
    const spawn = getRandomSpawn();
    const player = {
      id: socket.id,
      name: name,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      angle: 0,
      health: GAME_CONFIG.PLAYER_HEALTH,
      score: 0,
      kills: 0,
      deaths: 0,
      alive: true,
      onGround: false,
      lastShot: 0,
      color: `hsl(${Math.random() * 360}, 70%, 50%)`,
      // Abilities
      abilities: {
        dash: { lastUsed: 0, cooldown: GAME_CONFIG.DASH_COOLDOWN },
        grenade: { lastUsed: 0, cooldown: GAME_CONFIG.GRENADE_COOLDOWN },
        shield: { active: false, lastUsed: 0, cooldown: GAME_CONFIG.SHIELD_COOLDOWN, endTime: 0 },
        doubleJump: { used: false }
      }
    };

    players.set(socket.id, player);

    socket.emit('game joined', {
      playerId: socket.id,
      gameConfig: GAME_CONFIG,
      worldMap: WORLD_MAP
    });

    socket.broadcast.emit('player joined', player);

    console.log(`🎮 ${name} joined the game`);
  });

  socket.on('player move', (data) => {
    const player = players.get(socket.id);
    if (player && player.alive) {
      player.vx = data.vx || 0;
      if (data.jump && player.onGround) {
        player.vy = GAME_CONFIG.JUMP_FORCE;
        player.onGround = false;
      }
      player.angle = data.angle;
    }
  });

  socket.on('player shoot', (data) => {
    const player = players.get(socket.id);
    const now = Date.now();

    if (player && player.alive && now - player.lastShot > 200) {
      player.lastShot = now;

      const bulletId = generateId();
      const bullet = {
        id: bulletId,
        playerId: socket.id,
        x: player.x,
        y: player.y,
        vx: Math.cos(data.angle) * GAME_CONFIG.BULLET_SPEED,
        vy: Math.sin(data.angle) * GAME_CONFIG.BULLET_SPEED,
        createdAt: now
      };

      bullets.set(bulletId, bullet);
      io.emit('bullet created', bullet);
    }
  });

  // Ability handlers
  socket.on('use ability', (data) => {
    const player = players.get(socket.id);
    const now = Date.now();
    
    if (!player || !player.alive) return;
    
    switch(data.ability) {
      case 'dash':
        if (now - player.abilities.dash.lastUsed > player.abilities.dash.cooldown) {
          player.abilities.dash.lastUsed = now;
          const dashVx = Math.cos(player.angle) * GAME_CONFIG.DASH_FORCE;
          const dashVy = Math.sin(player.angle) * GAME_CONFIG.DASH_FORCE;
          player.vx += dashVx;
          player.vy += dashVy;
          io.emit('ability used', { playerId: socket.id, ability: 'dash', x: player.x, y: player.y });
        }
        break;
        
      case 'doubleJump':
        if (!player.abilities.doubleJump.used && !player.onGround) {
          player.abilities.doubleJump.used = true;
          player.vy = GAME_CONFIG.JUMP_FORCE * 0.8;
          io.emit('ability used', { playerId: socket.id, ability: 'doubleJump', x: player.x, y: player.y });
        }
        break;
        
      case 'shield':
        if (now - player.abilities.shield.lastUsed > player.abilities.shield.cooldown) {
          player.abilities.shield.lastUsed = now;
          player.abilities.shield.active = true;
          player.abilities.shield.endTime = now + GAME_CONFIG.SHIELD_DURATION;
          io.emit('ability used', { playerId: socket.id, ability: 'shield', x: player.x, y: player.y });
        }
        break;
        
      case 'grenade':
        if (now - player.abilities.grenade.lastUsed > player.abilities.grenade.cooldown) {
          player.abilities.grenade.lastUsed = now;
          const grenadeId = generateId();
          const grenade = {
            id: grenadeId,
            playerId: socket.id,
            x: player.x,
            y: player.y,
            vx: Math.cos(player.angle) * 8,
            vy: Math.sin(player.angle) * 8 - 2,
            createdAt: now,
            explodeTime: now + 2000
          };
          bullets.set(grenadeId, grenade);
          io.emit('grenade created', grenade);
        }
        break;

      case 'medkit':
        if (player.health < GAME_CONFIG.PLAYER_HEALTH) {
          player.health = Math.min(player.health + 50, GAME_CONFIG.PLAYER_HEALTH);
          io.emit('ability used', { playerId: socket.id, ability: 'medkit', x: player.x, y: player.y });
        }
        break;
    }
  });

  socket.on('disconnect', () => {
    const player = players.get(socket.id);
    if (player) {
      players.delete(socket.id);
      socket.broadcast.emit('player left', socket.id);
      console.log(`[-] ${player.name} disconnected`);
    }
  });
});

// Game physics loop
setInterval(() => {
  const now = Date.now();

  // Update players physics
  for (const [playerId, player] of players.entries()) {
    if (!player.alive) continue;

    // Apply gravity
    player.vy += GAME_CONFIG.GRAVITY;
    if (player.vy > GAME_CONFIG.MAX_FALL_SPEED) {
      player.vy = GAME_CONFIG.MAX_FALL_SPEED;
    }

    // Reset double jump when on ground
    if (player.onGround) {
      player.abilities.doubleJump.used = false;
    }

    // Update shield status
    if (player.abilities.shield.active && now > player.abilities.shield.endTime) {
      player.abilities.shield.active = false;
    }

    // Update position
    const newX = player.x + player.vx;
    const newY = player.y + player.vy;

    // Check horizontal collision
    if (canMoveToPosition(newX, player.y)) {
      player.x = newX;
    } else {
      player.vx = 0;
    }

    // Check vertical collision
    if (canMoveToPosition(player.x, newY)) {
      player.y = newY;
      player.onGround = false;
    } else {
      if (player.vy > 0) {
        player.onGround = true;
      }
      player.vy = 0;
    }

    // Apply friction
    player.vx *= 0.8;

    // Keep player in bounds
    player.x = Math.max(0, Math.min(GAME_CONFIG.WORLD_WIDTH, player.x));
    player.y = Math.max(0, Math.min(GAME_CONFIG.WORLD_HEIGHT, player.y));

    // Broadcast player position
    io.emit('player moved', {
      id: playerId,
      x: player.x,
      y: player.y,
      vx: player.vx,
      vy: player.vy,
      angle: player.angle,
      onGround: player.onGround
    });
  }

  // Update bullets
  for (const [bulletId, bullet] of bullets.entries()) {
    bullet.x += bullet.vx;
    bullet.y += bullet.vy;

    if (
      bullet.x < 0 || bullet.x > GAME_CONFIG.WORLD_WIDTH ||
      bullet.y < 0 || bullet.y > GAME_CONFIG.WORLD_HEIGHT ||
      now - bullet.createdAt > GAME_CONFIG.BULLET_LIFETIME
    ) {
      bullets.delete(bulletId);
      io.emit('bullet destroyed', bulletId);
      continue;
    }

    // Check bullet collision with players
    for (const [playerId, player] of players.entries()) {
      if (playerId !== bullet.playerId && player.alive && checkCollision(bullet, player)) {
        // Check if player has shield
        if (player.abilities.shield.active) {
          bullets.delete(bulletId);
          io.emit('bullet destroyed', bulletId);
          break;
        }

        player.health -= 25;
        bullets.delete(bulletId);
        io.emit('bullet destroyed', bulletId);

        if (player.health <= 0) {
          player.alive = false;
          player.deaths++;

          const killer = players.get(bullet.playerId);
          if (killer) {
            killer.kills++;
            killer.score += 100;
          }

          io.emit('player killed', {
            killedId: playerId,
            killerId: bullet.playerId
          });

          setTimeout(() => {
            if (players.has(playerId)) {
              const spawn = getRandomSpawn();
              player.x = spawn.x;
              player.y = spawn.y;
              player.vx = 0;
              player.vy = 0;
              player.health = GAME_CONFIG.PLAYER_HEALTH;
              player.alive = true;
              player.onGround = false;

              io.emit('player respawned', {
                id: playerId,
                x: player.x,
                y: player.y,
                health: player.health
              });
            }
          }, GAME_CONFIG.RESPAWN_TIME);
        } else {
          io.emit('player damaged', {
            id: playerId,
            health: player.health
          });
        }
        break;
      }
    }
  }

  // Send game state occasionally
  if (Math.random() < 0.05) {
    const gameState = {
      players: Array.from(players.values()),
      bullets: Array.from(bullets.values())
    };
    io.emit('game state', gameState);
  }
}, 1000 / GAME_CONFIG.TICK_RATE);

// 🟢 Start Server
server.listen(PORT, () => {
  console.log(`✅ Server live at http://localhost:${PORT}`);
});
