// Game client for multiplayer 2D shooter
class Game {
    constructor() {
        this.socket = io();
        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.minimap = document.getElementById('minimapCanvas');
        this.minimapCtx = this.minimap.getContext('2d');
        
        // Game state
        this.players = new Map();
        this.bullets = new Map();
        this.localPlayer = null;
        this.gameConfig = null;
        this.camera = { x: 0, y: 0 };
        this.mousePos = { x: 0, y: 0 };
        this.keys = {};
        
        // UI elements
        this.loginScreen = document.getElementById('login-screen');
        this.gameScreen = document.getElementById('game-screen');
        this.joinForm = document.getElementById('join-form');
        this.playerNameInput = document.getElementById('player-name');
        this.healthFill = document.getElementById('health-fill');
        this.healthText = document.getElementById('health-text');
        this.scoreElement = document.getElementById('score');
        this.killsElement = document.getElementById('kills');
        this.deathsElement = document.getElementById('deaths');
        this.leaderboardList = document.getElementById('leaderboard-list');
        this.gameMessages = document.getElementById('game-messages');
        this.deathScreen = document.getElementById('death-screen');
        this.respawnTimer = document.getElementById('respawn-timer');
        
        this.init();
    }
    
    init() {
        this.setupCanvas();
        this.setupEventListeners();
        this.setupSocketListeners();
        this.gameLoop();
    }
    
    setupCanvas() {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
        this.minimap.width = 146;
        this.minimap.height = 146;
        
        window.addEventListener('resize', () => {
            this.canvas.width = window.innerWidth;
            this.canvas.height = window.innerHeight;
        });
    }
    
    setupEventListeners() {
        // Join form
        this.joinForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const playerName = this.playerNameInput.value.trim();
            if (playerName) {
                this.socket.emit('join game', playerName);
            }
        });
        
        // Mouse events
        this.canvas.addEventListener('mousemove', (e) => {
            const rect = this.canvas.getBoundingClientRect();
            this.mousePos.x = e.clientX - rect.left;
            this.mousePos.y = e.clientY - rect.top;
        });
        
        this.canvas.addEventListener('click', (e) => {
            this.shoot();
        });
        
        // Keyboard events
        document.addEventListener('keydown', (e) => {
            this.keys[e.code] = true;
            if (e.code === 'Space') {
                e.preventDefault();
                this.shoot();
            }
        });
        
        document.addEventListener('keyup', (e) => {
            this.keys[e.code] = false;
        });
        
        // Prevent context menu
        this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    
    setupSocketListeners() {
        this.socket.on('game joined', (data) => {
            this.localPlayer = data.playerId;
            this.gameConfig = data.gameConfig;
            this.loginScreen.classList.add('hidden');
            this.gameScreen.classList.remove('hidden');
            this.addGameMessage('Welcome to the battle!', 'join');
        });
        
        this.socket.on('player joined', (player) => {
            this.players.set(player.id, player);
            this.addGameMessage(`${player.name} joined the battle`, 'join');
        });
        
        this.socket.on('player moved', (data) => {
            const player = this.players.get(data.id);
            if (player) {
                player.x = data.x;
                player.y = data.y;
                player.angle = data.angle;
            }
        });
        
        this.socket.on('player left', (playerId) => {
            const player = this.players.get(playerId);
            if (player) {
                this.addGameMessage(`${player.name} left the battle`, 'death');
                this.players.delete(playerId);
            }
        });
        
        this.socket.on('bullet created', (bullet) => {
            this.bullets.set(bullet.id, bullet);
        });
        
        this.socket.on('bullet destroyed', (bulletId) => {
            this.bullets.delete(bulletId);
        });
        
        this.socket.on('player killed', (data) => {
            const killed = this.players.get(data.killedId);
            const killer = this.players.get(data.killerId);
            
            if (killed && killer) {
                this.addGameMessage(`💀 ${killer.name} eliminated ${killed.name}`, 'kill');
            }
            
            if (data.killedId === this.localPlayer) {
                this.showDeathScreen();
            }
        });
        
        this.socket.on('player respawned', (data) => {
            const player = this.players.get(data.id);
            if (player) {
                player.x = data.x;
                player.y = data.y;
                player.health = data.health;
                player.alive = true;
            }
            
            if (data.id === this.localPlayer) {
                this.hideDeathScreen();
            }
        });
        
        this.socket.on('player damaged', (data) => {
            const player = this.players.get(data.id);
            if (player) {
                player.health = data.health;
            }
        });
        
        this.socket.on('game state', (gameState) => {
            // Update players
            gameState.players.forEach(playerData => {
                this.players.set(playerData.id, playerData);
            });
            
            // Update leaderboard
            this.updateLeaderboard();
        });
    }
    
    handleInput() {
        if (!this.localPlayer || !this.gameConfig) return;
        
        const player = this.players.get(this.localPlayer);
        if (!player || !player.alive) return;
        
        let dx = 0, dy = 0;
        
        // Movement
        if (this.keys['KeyW'] || this.keys['ArrowUp']) dy -= 1;
        if (this.keys['KeyS'] || this.keys['ArrowDown']) dy += 1;
        if (this.keys['KeyA'] || this.keys['ArrowLeft']) dx -= 1;
        if (this.keys['KeyD'] || this.keys['ArrowRight']) dx += 1;
        
        // Normalize diagonal movement
        if (dx !== 0 && dy !== 0) {
            dx *= 0.707;
            dy *= 0.707;
        }
        
        // Update position
        if (dx !== 0 || dy !== 0) {
            const newX = player.x + dx * this.gameConfig.PLAYER_SPEED;
            const newY = player.y + dy * this.gameConfig.PLAYER_SPEED;
            
            // Calculate angle towards mouse
            const worldMouseX = this.mousePos.x + this.camera.x;
            const worldMouseY = this.mousePos.y + this.camera.y;
            const angle = Math.atan2(worldMouseY - player.y, worldMouseX - player.x);
            
            this.socket.emit('player move', {
                x: newX,
                y: newY,
                angle: angle
            });
        }
    }
    
    shoot() {
        if (!this.localPlayer) return;
        
        const player = this.players.get(this.localPlayer);
        if (!player || !player.alive) return;
        
        const worldMouseX = this.mousePos.x + this.camera.x;
        const worldMouseY = this.mousePos.y + this.camera.y;
        const angle = Math.atan2(worldMouseY - player.y, worldMouseX - player.x);
        
        this.socket.emit('player shoot', { angle });
    }
    
    updateCamera() {
        if (!this.localPlayer) return;
        
        const player = this.players.get(this.localPlayer);
        if (!player) return;
        
        // Center camera on player
        this.camera.x = player.x - this.canvas.width / 2;
        this.camera.y = player.y - this.canvas.height / 2;
        
        // Keep camera within world bounds
        if (this.gameConfig) {
            this.camera.x = Math.max(0, Math.min(this.gameConfig.WORLD_WIDTH - this.canvas.width, this.camera.x));
            this.camera.y = Math.max(0, Math.min(this.gameConfig.WORLD_HEIGHT - this.canvas.height, this.camera.y));
        }
    }
    
    render() {
        // Clear canvas
        this.ctx.fillStyle = '#0f0f23';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        
        // Draw grid
        this.drawGrid();
        
        // Draw players
        for (const player of this.players.values()) {
            this.drawPlayer(player);
        }
        
        // Draw bullets
        for (const bullet of this.bullets.values()) {
            this.drawBullet(bullet);
        }
        
        // Update UI
        this.updateUI();
        
        // Draw minimap
        this.drawMinimap();
    }
    
    drawGrid() {
        if (!this.gameConfig) return;
        
        this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        this.ctx.lineWidth = 1;
        
        const gridSize = 100;
        const startX = Math.floor(this.camera.x / gridSize) * gridSize;
        const startY = Math.floor(this.camera.y / gridSize) * gridSize;
        
        for (let x = startX; x < this.camera.x + this.canvas.width; x += gridSize) {
            this.ctx.beginPath();
            this.ctx.moveTo(x - this.camera.x, 0);
            this.ctx.lineTo(x - this.camera.x, this.canvas.height);
            this.ctx.stroke();
        }
        
        for (let y = startY; y < this.camera.y + this.canvas.height; y += gridSize) {
            this.ctx.beginPath();
            this.ctx.moveTo(0, y - this.camera.y);
            this.ctx.lineTo(this.canvas.width, y - this.camera.y);
            this.ctx.stroke();
        }
    }
    
    drawPlayer(player) {
        const x = player.x - this.camera.x;
        const y = player.y - this.camera.y;
        
        // Skip if player is off-screen
        if (x < -50 || x > this.canvas.width + 50 || y < -50 || y > this.canvas.height + 50) {
            return;
        }
        
        this.ctx.save();
        this.ctx.translate(x, y);
        this.ctx.rotate(player.angle);
        
        // Player body
        this.ctx.fillStyle = player.alive ? player.color : '#666';
        this.ctx.fillRect(-15, -10, 30, 20);
        
        // Player gun
        this.ctx.fillStyle = player.alive ? '#333' : '#222';
        this.ctx.fillRect(15, -2, 20, 4);
        
        this.ctx.restore();
        
        // Player name
        this.ctx.fillStyle = 'white';
        this.ctx.font = '12px Arial';
        this.ctx.textAlign = 'center';
        this.ctx.fillText(player.name, x, y - 25);
        
        // Health bar
        if (player.alive && player.health < 100) {
            const barWidth = 30;
            const barHeight = 4;
            
            this.ctx.fillStyle = 'red';
            this.ctx.fillRect(x - barWidth/2, y + 20, barWidth, barHeight);
            
            this.ctx.fillStyle = 'green';
            this.ctx.fillRect(x - barWidth/2, y + 20, (player.health / 100) * barWidth, barHeight);
        }
        
        // Highlight local player
        if (player.id === this.localPlayer) {
            this.ctx.strokeStyle = '#ffd93d';
            this.ctx.lineWidth = 2;
            this.ctx.beginPath();
            this.ctx.arc(x, y, 25, 0, Math.PI * 2);
            this.ctx.stroke();
        }
    }
    
    drawBullet(bullet) {
        const x = bullet.x - this.camera.x;
        const y = bullet.y - this.camera.y;
        
        this.ctx.fillStyle = '#ffff00';
        this.ctx.beginPath();
        this.ctx.arc(x, y, 3, 0, Math.PI * 2);
        this.ctx.fill();
    }
    
    drawMinimap() {
        if (!this.gameConfig) return;
        
        this.minimapCtx.fillStyle = '#000';
        this.minimapCtx.fillRect(0, 0, 146, 146);
        
        const scaleX = 146 / this.gameConfig.WORLD_WIDTH;
        const scaleY = 146 / this.gameConfig.WORLD_HEIGHT;
        
        // Draw players on minimap
        for (const player of this.players.values()) {
            const x = player.x * scaleX;
            const y = player.y * scaleY;
            
            this.minimapCtx.fillStyle = player.id === this.localPlayer ? '#ffd93d' : player.color;
            this.minimapCtx.beginPath();
            this.minimapCtx.arc(x, y, 2, 0, Math.PI * 2);
            this.minimapCtx.fill();
        }
    }
    
    updateUI() {
        const player = this.players.get(this.localPlayer);
        if (player) {
            // Health bar
            const healthPercent = Math.max(0, player.health / 100);
            this.healthFill.style.width = `${healthPercent * 100}%`;
            this.healthText.textContent = Math.max(0, player.health);
            
            // Score
            this.scoreElement.textContent = player.score || 0;
            this.killsElement.textContent = player.kills || 0;
            this.deathsElement.textContent = player.deaths || 0;
        }
    }
    
    updateLeaderboard() {
        const sortedPlayers = Array.from(this.players.values())
            .sort((a, b) => (b.score || 0) - (a.score || 0))
            .slice(0, 5);
        
        this.leaderboardList.innerHTML = '';
        
        sortedPlayers.forEach((player, index) => {
            const entry = document.createElement('div');
            entry.className = 'leaderboard-entry';
            if (player.id === this.localPlayer) {
                entry.classList.add('own');
            }
            
            entry.innerHTML = `
                <span>${index + 1}. ${player.name}</span>
                <span>${player.score || 0}</span>
            `;
            
            this.leaderboardList.appendChild(entry);
        });
    }
    
    addGameMessage(message, type = 'info') {
        const messageElement = document.createElement('div');
        messageElement.className = `game-message ${type}`;
        messageElement.textContent = message;
        
        this.gameMessages.appendChild(messageElement);
        
        // Remove old messages
        while (this.gameMessages.children.length > 5) {
            this.gameMessages.removeChild(this.gameMessages.firstChild);
        }
        
        // Auto-remove message after 5 seconds
        setTimeout(() => {
            if (messageElement.parentNode) {
                messageElement.parentNode.removeChild(messageElement);
            }
        }, 5000);
    }
    
    showDeathScreen() {
        this.deathScreen.classList.remove('hidden');
        let timeLeft = 3;
        this.respawnTimer.textContent = timeLeft;
        
        const countdown = setInterval(() => {
            timeLeft--;
            this.respawnTimer.textContent = timeLeft;
            
            if (timeLeft <= 0) {
                clearInterval(countdown);
                this.hideDeathScreen();
            }
        }, 1000);
    }
    
    hideDeathScreen() {
        this.deathScreen.classList.add('hidden');
    }
    
    gameLoop() {
        this.handleInput();
        this.updateCamera();
        this.render();
        requestAnimationFrame(() => this.gameLoop());
    }
}

// Start the game when the page loads
window.addEventListener('DOMContentLoaded', () => {
    new Game();
});
