const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

const PORT = process.env.PORT || 3000;

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// Game state
const players = new Map();
const bullets = new Map();
const powerUps = new Map();
let gameStarted = false;

// Game configuration
const GAME_CONFIG = {
  WORLD_WIDTH: 2000,
  WORLD_HEIGHT: 2000,
  PLAYER_SPEED: 5,
  BULLET_SPEED: 10,
  BULLET_LIFETIME: 3000,
  PLAYER_HEALTH: 100,
  RESPAWN_TIME: 3000,
  TICK_RATE: 60
};

// Game utilities
function generateId() {
  return Math.random().toString(36).substr(2, 9);
}

function distance(pos1, pos2) {
  return Math.sqrt(Math.pow(pos1.x - pos2.x, 2) + Math.pow(pos1.y - pos2.y, 2));
}

function checkCollision(obj1, obj2, radius = 20) {
  return distance(obj1, obj2) < radius;
}

// Generate random spawn position
function getRandomSpawnPosition() {
  return {
    x: Math.random() * (GAME_CONFIG.WORLD_WIDTH - 100) + 50,
    y: Math.random() * (GAME_CONFIG.WORLD_HEIGHT - 100) + 50
  };
}

// Socket.IO connection handling
io.on('connection', (socket) => {
  console.log('Player connected:', socket.id);

  // Handle player joining game
  socket.on('join game', (playerName) => {
    const spawnPos = getRandomSpawnPosition();
    const player = {
      id: socket.id,
      name: playerName,
      x: spawnPos.x,
      y: spawnPos.y,
      angle: 0,
      health: GAME_CONFIG.PLAYER_HEALTH,
      score: 0,
      kills: 0,
      deaths: 0,
      alive: true,
      lastShot: 0,
      color: `hsl(${Math.random() * 360}, 70%, 50%)`
    };
    
    players.set(socket.id, player);
    
    // Send initial game state to new player
    socket.emit('game joined', {
      playerId: socket.id,
      gameConfig: GAME_CONFIG
    });
    
    // Broadcast new player to others
    socket.broadcast.emit('player joined', player);
    
    console.log(`${playerName} joined the game`);
  });

  // Handle player movement
  socket.on('player move', (data) => {
    const player = players.get(socket.id);
    if (player && player.alive) {
      player.x = Math.max(0, Math.min(GAME_CONFIG.WORLD_WIDTH, data.x));
      player.y = Math.max(0, Math.min(GAME_CONFIG.WORLD_HEIGHT, data.y));
      player.angle = data.angle;
      
      // Broadcast movement to other players
      socket.broadcast.emit('player moved', {
        id: socket.id,
        x: player.x,
        y: player.y,
        angle: player.angle
      });
    }
  });

  // Handle shooting
  socket.on('player shoot', (data) => {
    const player = players.get(socket.id);
    const now = Date.now();
    
    if (player && player.alive && (now - player.lastShot) > 150) { // Rate limit shooting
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
      
      // Broadcast bullet to all players
      io.emit('bullet created', bullet);
    }
  });

  // Handle player disconnect
  socket.on('disconnect', () => {
    const player = players.get(socket.id);
    if (player) {
      players.delete(socket.id);
      socket.broadcast.emit('player left', socket.id);
      console.log(`${player.name} left the game`);
    }
  });
});

// Game loop
setInterval(() => {
  const now = Date.now();
  
  // Update bullets
  for (const [bulletId, bullet] of bullets.entries()) {
    // Move bullet
    bullet.x += bullet.vx;
    bullet.y += bullet.vy;
    
    // Remove bullets that are out of bounds or too old
    if (bullet.x < 0 || bullet.x > GAME_CONFIG.WORLD_WIDTH || 
        bullet.y < 0 || bullet.y > GAME_CONFIG.WORLD_HEIGHT ||
        (now - bullet.createdAt) > GAME_CONFIG.BULLET_LIFETIME) {
      bullets.delete(bulletId);
      io.emit('bullet destroyed', bulletId);
      continue;
    }
    
    // Check bullet collisions with players
    for (const [playerId, player] of players.entries()) {
      if (player.alive && playerId !== bullet.playerId && 
          checkCollision(bullet, player, 25)) {
        
        // Damage player
        player.health -= 25;
        
        // Remove bullet
        bullets.delete(bulletId);
        io.emit('bullet destroyed', bulletId);
        
        if (player.health <= 0) {
          // Player killed
          player.alive = false;
          player.deaths++;
          
          // Award kill to shooter
          const shooter = players.get(bullet.playerId);
          if (shooter) {
            shooter.kills++;
            shooter.score += 100;
          }
          
          io.emit('player killed', {
            killedId: playerId,
            killerId: bullet.playerId
          });
          
          // Respawn player after delay
          setTimeout(() => {
            if (players.has(playerId)) {
              const spawnPos = getRandomSpawnPosition();
              player.x = spawnPos.x;
              player.y = spawnPos.y;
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
        } else {
          // Player damaged but alive
          io.emit('player damaged', {
            id: playerId,
            health: player.health
          });
        }
        break;
      }
    }
  }
  
  // Broadcast game state every few ticks
  if (Math.random() < 0.1) { // 10% chance each tick
    const gameState = {
      players: Array.from(players.values()),
      bullets: Array.from(bullets.values())
    };
    io.emit('game state', gameState);
  }
}, 1000 / GAME_CONFIG.TICK_RATE);

server.listen(PORT, () => {
  console.log(`Multiplayer Shooter Server running on port ${PORT}`);
  console.log(`Game world: ${GAME_CONFIG.WORLD_WIDTH}x${GAME_CONFIG.WORLD_HEIGHT}`);
});
