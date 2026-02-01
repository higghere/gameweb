const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const bodyParser = require('body-parser');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

const PORT = process.env.PORT || 3000;

// Hardcoded user database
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
  "Harsh": "Feastables",
  "Nalin": "NAKSH",
  "NAKSH": "Nalin",
  "demo": "demo"
};

// Middleware
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname)));
app.use(express.static(path.join(__dirname, 'public')));

// Routes
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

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
let bulletTimeActive = false;
let bulletTimeEndTime = 0;
let bulletTimeTriggeredBy = null;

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

// Generate world map
function generateWorldMap() {
  const mapWidth = Math.floor(GAME_CONFIG.WORLD_WIDTH / GAME_CONFIG.TILE_SIZE);
  const mapHeight = Math.floor(GAME_CONFIG.WORLD_HEIGHT / GAME_CONFIG.TILE_SIZE);
  const map = [];
  
  for (let y = 0; y < mapHeight; y++) {
    map[y] = [];
    for (let x = 0; x < mapWidth; x++) {
      // Create platforms instead of random walls
      if (y === mapHeight - 1) {
        map[y][x] = 1; // Ground
      } else if (y === mapHeight - 5 && x > 10 && x < 20) {
        map[y][x] = 1; // Platform
      } else if (y === mapHeight - 10 && x > 30 && x < 40) {
        map[y][x] = 1; // Platform
      } else if (x === 0 || x === mapWidth - 1) {
        map[y][x] = 1; // Side walls
      } else {
        map[y][x] = 0; // Air
      }
    }
  }
  return map;
}

const WORLD_MAP = generateWorldMap();

const TILE_TYPES = {
  0: { solid: false, name: 'Air' },
  1: { solid: true, name: 'Ground' }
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
  return {
    x: Math.random() * (GAME_CONFIG.WORLD_WIDTH - 100) + 50,
    y: 100 // Spawn high up so player falls down
  };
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

// Socket.IO connection handling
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

    // Check if player can shoot (normal cooldown or bullet time)
    const canShoot = bulletTimeActive && bulletTimeTriggeredBy === socket.id 
      ? true 
      : (player && player.alive && now - player.lastShot > 200);

    if (canShoot && player && player.alive) {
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
          
          // Use the angle from data (mouse aim direction) for throwing
          const throwPower = 10; // Adjust this for throw strength
          const grenade = {
            id: grenadeId,
            playerId: socket.id,
            x: player.x,
            y: player.y,
            vx: Math.cos(data.angle) * throwPower,
            vy: Math.sin(data.angle) * throwPower,
            createdAt: now,
            explodeTime: now + 3000, // 3 seconds fuse
            type: 'grenade',
            bounced: false
          };
          bullets.set(grenadeId, grenade);
          io.emit('grenade created', grenade);
          io.emit('ability used', { playerId: socket.id, ability: 'grenade', x: player.x, y: player.y });
          console.log(`💣 ${player.name} threw grenade at angle ${(data.angle * 180 / Math.PI).toFixed(1)}°`);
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

  // Check if bullet time should end
  if (bulletTimeActive && now >= bulletTimeEndTime) {
    bulletTimeActive = false;
    bulletTimeTriggeredBy = null;
    io.emit('bullet time deactivated');
    console.log('⏰ Bullet time ended!');
  }

  // Update players physics
  for (const [playerId, player] of players.entries()) {
    if (!player.alive) continue;

    // Deactivate shield if time is up
    if (player.abilities.shield.active && now > player.abilities.shield.endTime) {
      player.abilities.shield.active = false;
    }

    // Apply gravity
    player.vy += GAME_CONFIG.GRAVITY;
    if (player.vy > GAME_CONFIG.MAX_FALL_SPEED) {
      player.vy = GAME_CONFIG.MAX_FALL_SPEED;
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

  // Update bullets and grenades
  for (const [bulletId, bullet] of bullets.entries()) {
    // Handle grenades differently from regular bullets
    if (bullet.type === 'grenade') {
      // Apply gravity to grenades
      bullet.vy += GAME_CONFIG.GRAVITY;
      
      // Update position
      const newX = bullet.x + bullet.vx;
      const newY = bullet.y + bullet.vy;
      
      // Check for collision with tiles
      if (!canMoveToPosition(newX, bullet.y)) {
        // Horizontal collision - bounce
        bullet.vx *= -0.6;
        bullet.bounced = true;
      } else {
        bullet.x = newX;
      }
      
      if (!canMoveToPosition(bullet.x, newY)) {
        // Vertical collision - bounce
        if (bullet.vy > 0) {
          bullet.vy *= -0.4;
          bullet.vx *= 0.8; // Apply friction
          bullet.bounced = true;
        }
      } else {
        bullet.y = newY;
      }
      
      // Check if grenade should explode
      if (now >= bullet.explodeTime) {
        // Create explosion
        const explosionRadius = 80;
        
        // Damage players within explosion radius
        for (const [playerId, player] of players.entries()) {
          if (player.alive) {
            const dist = distance(bullet, player);
            if (dist <= explosionRadius) {
              const damage = Math.max(10, 60 - (dist / explosionRadius) * 50);
              player.health -= damage;
              
              // Knockback effect
              const angle = Math.atan2(player.y - bullet.y, player.x - bullet.x);
              const knockback = Math.max(5, 15 - (dist / explosionRadius) * 10);
              player.vx += Math.cos(angle) * knockback;
              player.vy += Math.sin(angle) * knockback - 3;
              
              io.emit('player damaged', { id: playerId, health: player.health });
              
              if (player.health <= 0) {
                player.alive = false;
                player.deaths++;
                
                const killer = players.get(bullet.playerId);
                if (killer && killer.id !== playerId) {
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
                    
                    io.emit('player respawned', {
                      id: playerId,
                      x: player.x,
                      y: player.y,
                      health: player.health
                    });
                  }
                }, GAME_CONFIG.RESPAWN_TIME);
              }
            }
          }
        }
        
        // Emit explosion event
        io.emit('explosion', {
          x: bullet.x,
          y: bullet.y,
          radius: explosionRadius
        });
        
        bullets.delete(bulletId);
        io.emit('bullet destroyed', bulletId);
        continue;
      }
      
      // Remove grenades that go out of bounds
      if (
        bullet.x < 0 || bullet.x > GAME_CONFIG.WORLD_WIDTH ||
        bullet.y > GAME_CONFIG.WORLD_HEIGHT
      ) {
        bullets.delete(bulletId);
        io.emit('bullet destroyed', bulletId);
        continue;
      }
    } else {
      // Regular bullet physics
      bullet.x += bullet.vx;
      bullet.y += bullet.vy;
      
      // Check for collision with tiles
      if (!canMoveToPosition(bullet.x, bullet.y)) {
        bullets.delete(bulletId);
        io.emit('bullet destroyed', bulletId);
        continue;
      }
      
      if (
        bullet.x < 0 || bullet.x > GAME_CONFIG.WORLD_WIDTH ||
        bullet.y < 0 || bullet.y > GAME_CONFIG.WORLD_HEIGHT ||
        now - bullet.createdAt > GAME_CONFIG.BULLET_LIFETIME
      ) {
        bullets.delete(bulletId);
        io.emit('bullet destroyed', bulletId);
        continue;
      }
    }

    // Check bullet collision with players (skip grenades)
    if (bullet.type !== 'grenade') {
      for (const [playerId, player] of players.entries()) {
        if (playerId !== bullet.playerId && player.alive && checkCollision(bullet, player)) {
          // Check for parry (shield active and bullet close)
          const bulletToPlayer = distance(bullet, player);
          if (player.abilities.shield.active && bulletToPlayer <= 40 && now <= player.abilities.shield.endTime) {
            // Successful parry! Trigger bullet time
            bulletTimeActive = true;
            bulletTimeEndTime = now + 5000; // 5 seconds of bullet time
            bulletTimeTriggeredBy = playerId;
            
            // Remove the bullet
            bullets.delete(bulletId);
            io.emit('bullet destroyed', bulletId);
            
            // Notify all clients about bullet time
            io.emit('bullet time activated', {
              triggeredBy: playerId,
              duration: 5000
            });
            
            // Create parry effect
            io.emit('parry successful', {
              playerId: playerId,
              x: player.x,
              y: player.y
            });
            
            console.log(`🛡️ Parry! ${player.name} activated bullet time!`);
            break;
          } else {
            // Regular hit
            player.health -= 25;
            bullets.delete(bulletId);
            io.emit('bullet destroyed', bulletId);
            io.emit('player damaged', { id: playerId, health: player.health });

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

                  io.emit('player respawned', {
                    id: playerId,
                    x: player.x,
                    y: player.y,
                    health: player.health
                  });
                }
              }, GAME_CONFIG.RESPAWN_TIME);
            }
            break;
          }
        }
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

server.listen(PORT, () => {
  console.log(`✅ Mini Militia Server live at http://localhost:${PORT}`);
});
