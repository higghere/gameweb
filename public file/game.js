class Game {
    constructor() {
        this.socket = io();
        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');
        
        // Game state
        this.players = new Map();
        this.bullets = new Map();
        this.localPlayer = null;
        this.gameConfig = null;
        this.worldMap = null;
        this.camera = { x: 0, y: 0 };
        this.mousePos = { x: 0, y: 0 };
        this.keys = {};
        
        // Particle system
        this.particles = [];
        this.muzzleFlashes = [];
        this.abilityEffects = [];
        
        // Abilities tracking
        this.abilities = {
            dash: { cooldown: 3000, lastUsed: 0 },
            grenade: { cooldown: 5000, lastUsed: 0 },
            shield: { cooldown: 8000, lastUsed: 0 },
            doubleJump: { used: false }
        };
        
        // Tile types with colors
        this.tileTypes = {
            0: { color: '#87CEEB', solid: false, name: 'Air' },        // Sky blue air
            1: { color: '#8B4513', solid: true, name: 'Ground' }       // Brown ground
        };
        
        // UI elements
        this.loginScreen = document.getElementById('login-screen');
        this.gameScreen = document.getElementById('game-screen');
        this.loginForm = document.getElementById('login-form');
        this.usernameInput = document.getElementById('username');
        this.passwordInput = document.getElementById('password');
        this.healthFill = document.getElementById('health-fill');
        this.scoreElement = document.getElementById('score');
        this.killsElement = document.getElementById('kills');
        this.deathsElement = document.getElementById('deaths');
        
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
        
        window.addEventListener('resize', () => {
            this.canvas.width = window.innerWidth;
            this.canvas.height = window.innerHeight;
        });
    }
    
    setupEventListeners() {
        // Login form
        this.loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const username = this.usernameInput.value.trim();
            const password = this.passwordInput.value.trim();
            
            if (!username || !password) {
                alert('Please enter both username and password');
                return;
            }
            
            try {
                const response = await fetch('/auth', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username, password })
                });
                
                const result = await response.json();
                
                if (result.success) {
                    this.socket.emit('join game', username);
                } else {
                    alert('Login failed: ' + result.message);
                }
            } catch (error) {
                alert('Error connecting to server');
                console.error(error);
            }
        });
        
        // Mouse events
        this.canvas.addEventListener('mousemove', (e) => {
            const rect = this.canvas.getBoundingClientRect();
            this.mousePos.x = e.clientX - rect.left;
            this.mousePos.y = e.clientY - rect.top;
        });
        
        this.canvas.addEventListener('click', () => {
            this.shoot();
        });
        
        // Keyboard events with pressed state tracking
        this.keyPressed = {};
        
        document.addEventListener('keydown', (e) => {
            this.keys[e.code] = true;
            
            // Only trigger on initial press (not continuous hold)
            if (!this.keyPressed[e.code]) {
                this.keyPressed[e.code] = true;
                
                if (e.code === 'Space') {
                    e.preventDefault();
                    this.shoot();
                }
                
                // Ability keys - only trigger on initial press
                if (e.code === 'KeyQ') {
                    this.useAbility('dash');
                } else if (e.code === 'KeyE') {
                    this.useAbility('grenade');
                } else if (e.code === 'KeyR') {
                    this.useAbility('shield');
                } else if (e.code === 'KeyF') {
                    this.useAbility('medkit');
                }
            }
        });
        
        document.addEventListener('keyup', (e) => {
            this.keys[e.code] = false;
            this.keyPressed[e.code] = false;
        });
        
        // Prevent context menu
        this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    
    setupSocketListeners() {
        this.socket.on('game joined', (data) => {
            this.localPlayer = data.playerId;
            this.gameConfig = data.gameConfig;
            this.worldMap = data.worldMap;
            this.loginScreen.classList.add('hidden');
            this.gameScreen.classList.remove('hidden');
            console.log('🎮 Joined game successfully!');
        });
        
        this.socket.on('player joined', (player) => {
            this.players.set(player.id, player);
            console.log(`${player.name} joined the game`);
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
                console.log(`${player.name} left the game`);
                this.players.delete(playerId);
            }
        });
        
        this.socket.on('bullet created', (bullet) => {
            this.bullets.set(bullet.id, bullet);
            
            // Create muzzle flash
            const player = this.players.get(bullet.playerId);
            if (player) {
                this.createMuzzleFlash(player.x, player.y, bullet.vx, bullet.vy);
            }
        });
        
        this.socket.on('bullet destroyed', (bulletId) => {
            this.bullets.delete(bulletId);
        });
        
        this.socket.on('player killed', (data) => {
            const killed = this.players.get(data.killedId);
            const killer = this.players.get(data.killerId);
            
            if (killed && killer) {
                console.log(`💀 ${killer.name} eliminated ${killed.name}`);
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
        });
        
        this.socket.on('player damaged', (data) => {
            const player = this.players.get(data.id);
            if (player) {
                player.health = data.health;
            }
        });
        
        this.socket.on('game state', (gameState) => {
            gameState.players.forEach(playerData => {
                this.players.set(playerData.id, playerData);
            });
            this.updateUI();
        });
        
        this.socket.on('ability used', (data) => {
            this.createAbilityEffect(data.playerId, data.ability, data.x, data.y);
        });
    }

    useAbility(ability) {
        if (!this.localPlayer || !this.players.has(this.localPlayer)) return;
        
        const player = this.players.get(this.localPlayer);
        if (!player || !player.alive) return;

        const now = Date.now();
        const abilityData = player.abilities[ability];

        if (ability === 'medkit' && player.health < this.gameConfig.PLAYER_HEALTH) {
            player.health = Math.min(player.health + 50, this.gameConfig.PLAYER_HEALTH);
            console.log('Used medkit!');
        } else if (abilityData && now - abilityData.lastUsed > abilityData.cooldown) {
            abilityData.lastUsed = now;
            this.socket.emit('use ability', { ability });
            console.log(`Used ${ability}!`);
        }
    }

    handleInput() {
        if (!this.localPlayer || !this.gameConfig) return;
        
        const player = this.players.get(this.localPlayer);
        if (!player || !player.alive) return;
        
        let vx = 0;
        let jump = false;
        
        // Horizontal movement
        if (this.keys['KeyA'] || this.keys['ArrowLeft']) vx = -this.gameConfig.PLAYER_SPEED;
        if (this.keys['KeyD'] || this.keys['ArrowRight']) vx = this.gameConfig.PLAYER_SPEED;
        
        // Jumping - only trigger double jump on initial key press
        if (this.keys['KeyW'] || this.keys['ArrowUp'] || this.keys['Space']) {
            jump = true;
            
            // Handle double jump ability on initial press only
            if (!this.keyPressed['KeyW'] && !this.keyPressed['ArrowUp'] && !this.keyPressed['Space']) {
                if (!player.onGround && !this.abilities.doubleJump.used) {
                    this.useAbility('doubleJump');
                }
            }
        }
        
        // Calculate angle towards mouse
        const worldMouseX = this.mousePos.x + this.camera.x;
        const worldMouseY = this.mousePos.y + this.camera.y;
        const angle = Math.atan2(worldMouseY - player.y, worldMouseX - player.x);
        
        // Send movement data
        this.socket.emit('player move', {
            vx: vx,
            jump: jump,
            angle: angle
        });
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
        
        // Smooth camera following
        const targetX = player.x - this.canvas.width / 2;
        const targetY = player.y - this.canvas.height / 2;
        
        this.camera.x += (targetX - this.camera.x) * 0.1;
        this.camera.y += (targetY - this.camera.y) * 0.1;
        
        // Keep camera within world bounds
        if (this.gameConfig) {
            this.camera.x = Math.max(0, Math.min(this.gameConfig.WORLD_WIDTH - this.canvas.width, this.camera.x));
            this.camera.y = Math.max(0, Math.min(this.gameConfig.WORLD_HEIGHT - this.canvas.height, this.camera.y));
        }
    }
    
    // Particle System Methods
    createMuzzleFlash(x, y, vx, vy) {
        const angle = Math.atan2(vy, vx);
        const gunLength = 28; // Length from player center to gun tip
        const flashX = x + Math.cos(angle) * gunLength;
        const flashY = y + Math.sin(angle) * gunLength;
        
        // Create muzzle flash particles
        for (let i = 0; i < 8; i++) {
            const flashAngle = angle + (Math.random() - 0.5) * 0.8;
            const speed = Math.random() * 5 + 2;
            
            this.muzzleFlashes.push({
                x: flashX,
                y: flashY,
                vx: Math.cos(flashAngle) * speed,
                vy: Math.sin(flashAngle) * speed,
                life: 1.0,
                maxLife: 0.2,
                size: Math.random() * 4 + 2,
                color: Math.random() > 0.5 ? '#FFD700' : '#FF4500'
            });
        }
    }
    
    createImpactParticles(x, y) {
        // Create impact particles when bullet hits something
        for (let i = 0; i < 6; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 3 + 1;
            
            this.particles.push({
                x: x,
                y: y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - Math.random() * 2,
                gravity: 0.1,
                life: 1.0,
                maxLife: Math.random() * 1 + 0.5,
                size: Math.random() * 3 + 1,
                color: ['#FFD700', '#FF6B35', '#F7931E', '#FFB700'][Math.floor(Math.random() * 4)]
            });
        }
    }
    
    updateParticles() {
        // Update muzzle flash particles
        for (let i = this.muzzleFlashes.length - 1; i >= 0; i--) {
            const flash = this.muzzleFlashes[i];
            flash.x += flash.vx;
            flash.y += flash.vy;
            flash.life -= 1 / 60; // Assuming 60 FPS
            flash.vx *= 0.95; // Air resistance
            flash.vy *= 0.95;
            
            if (flash.life <= 0) {
                this.muzzleFlashes.splice(i, 1);
            }
        }
        
        // Update impact particles
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const particle = this.particles[i];
            particle.x += particle.vx;
            particle.y += particle.vy;
            particle.vy += particle.gravity;
            particle.life -= 1 / (particle.maxLife * 60);
            particle.vx *= 0.98; // Air resistance
            
            if (particle.life <= 0) {
                this.particles.splice(i, 1);
            }
        }
        
        // Update ability effect particles
        for (let i = this.abilityEffects.length - 1; i >= 0; i--) {
            const effect = this.abilityEffects[i];
            effect.x += effect.vx;
            effect.y += effect.vy;
            effect.vy += effect.gravity || 0;
            effect.life -= 1 / (effect.maxLife * 60);
            effect.vx *= effect.friction || 0.98;
            effect.vy *= effect.friction || 0.98;
            
            if (effect.life <= 0) {
                this.abilityEffects.splice(i, 1);
            }
        }
    }
    
    drawParticles() {
        // Draw muzzle flash particles
        for (const flash of this.muzzleFlashes) {
            const x = flash.x - this.camera.x;
            const y = flash.y - this.camera.y;
            const alpha = flash.life / flash.maxLife;
            
            this.ctx.save();
            this.ctx.globalAlpha = alpha;
            this.ctx.fillStyle = flash.color;
            this.ctx.beginPath();
            this.ctx.arc(x, y, flash.size * alpha, 0, Math.PI * 2);
            this.ctx.fill();
            
            // Add glow effect
            this.ctx.shadowColor = flash.color;
            this.ctx.shadowBlur = 10;
            this.ctx.beginPath();
            this.ctx.arc(x, y, flash.size * alpha * 0.5, 0, Math.PI * 2);
            this.ctx.fill();
            this.ctx.restore();
        }
        
        // Draw impact particles
        for (const particle of this.particles) {
            const x = particle.x - this.camera.x;
            const y = particle.y - this.camera.y;
            const alpha = particle.life;
            
            this.ctx.save();
            this.ctx.globalAlpha = alpha;
            this.ctx.fillStyle = particle.color;
            this.ctx.beginPath();
            this.ctx.arc(x, y, particle.size * alpha, 0, Math.PI * 2);
            this.ctx.fill();
            this.ctx.restore();
        }
    }
    
    render() {
        // Clear canvas
        this.ctx.fillStyle = '#1a1a1a';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        
        // Update particles
        this.updateParticles();
        
        // Draw tiles
        this.drawTiles();
        
        // Draw players
        for (const player of this.players.values()) {
            this.drawPlayer(player);
        }
        
        // Draw bullets
        for (const bullet of this.bullets.values()) {
            this.drawBullet(bullet);
        }
        
        // Draw particles
        this.drawParticles();
        
        // Draw ability effects
        this.drawAbilityEffects();
        
        // Draw UI
        this.drawUI();
    }
    
    drawTiles() {
        if (!this.worldMap || !this.gameConfig) return;
        
        const tileSize = this.gameConfig.TILE_SIZE;
        const startTileX = Math.floor(this.camera.x / tileSize);
        const startTileY = Math.floor(this.camera.y / tileSize);
        const endTileX = Math.ceil((this.camera.x + this.canvas.width) / tileSize);
        const endTileY = Math.ceil((this.camera.y + this.canvas.height) / tileSize);
        
        for (let tileY = startTileY; tileY <= endTileY; tileY++) {
            for (let tileX = startTileX; tileX <= endTileX; tileX++) {
                if (this.worldMap[tileY] && this.worldMap[tileY][tileX] !== undefined) {
                    const tileType = this.worldMap[tileY][tileX];
                    const tile = this.tileTypes[tileType];
                    
                    const x = tileX * tileSize - this.camera.x;
                    const y = tileY * tileSize - this.camera.y;
                    
                    // Draw tile
                    this.ctx.fillStyle = tile.color;
                    this.ctx.fillRect(x, y, tileSize, tileSize);
                    
                    // Draw tile borders for walls
                    if (tile.solid) {
                        this.ctx.strokeStyle = '#666';
                        this.ctx.lineWidth = 1;
                        this.ctx.strokeRect(x, y, tileSize, tileSize);
                    }
                    
                    // Add some texture to different tiles
                    if (tileType === 2) { // Grass
                        this.ctx.fillStyle = '#32CD32';
                        this.ctx.fillRect(x + 2, y + 2, 4, 4);
                        this.ctx.fillRect(x + 10, y + 8, 3, 3);
                        this.ctx.fillRect(x + 20, y + 5, 4, 4);
                    } else if (tileType === 3) { // Dirt
                        this.ctx.fillStyle = '#A0522D';
                        this.ctx.fillRect(x + 5, y + 5, 2, 2);
                        this.ctx.fillRect(x + 15, y + 12, 3, 3);
                        this.ctx.fillRect(x + 25, y + 8, 2, 2);
                    } else if (tileType === 4) { // Water
                        this.ctx.fillStyle = '#4169E1';
                        this.ctx.fillRect(x + 3, y + 3, 6, 2);
                        this.ctx.fillRect(x + 12, y + 10, 8, 2);
                        this.ctx.fillRect(x + 20, y + 15, 6, 2);
                    }
                }
            }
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
        this.ctx.fillStyle = player.alive ? (player.color || '#4CAF50') : '#666';
        this.ctx.fillRect(-12, -8, 24, 16);
        
        // Player gun
        this.ctx.fillStyle = player.alive ? '#333' : '#222';
        this.ctx.fillRect(12, -2, 16, 4);
        
        this.ctx.restore();
        
        // Player name
        this.ctx.fillStyle = 'white';
        this.ctx.font = '12px Arial';
        this.ctx.textAlign = 'center';
        this.ctx.fillText(player.name, x, y - 20);
        
        // Health bar
        if (player.alive && player.health < 100) {
            const barWidth = 24;
            const barHeight = 3;
            
            this.ctx.fillStyle = 'red';
            this.ctx.fillRect(x - barWidth/2, y + 15, barWidth, barHeight);
            
            this.ctx.fillStyle = 'green';
            this.ctx.fillRect(x - barWidth/2, y + 15, (player.health / 100) * barWidth, barHeight);
        }
        
        // Highlight local player
        if (player.id === this.localPlayer) {
            this.ctx.strokeStyle = '#FFD700';
            this.ctx.lineWidth = 2;
            this.ctx.beginPath();
            this.ctx.arc(x, y, 20, 0, Math.PI * 2);
            this.ctx.stroke();
        }
    }
    
    drawBullet(bullet) {
        const x = bullet.x - this.camera.x;
        const y = bullet.y - this.camera.y;
        
        this.ctx.fillStyle = '#FFFF00';
        this.ctx.beginPath();
        this.ctx.arc(x, y, 3, 0, Math.PI * 2);
        this.ctx.fill();
        
        // Add bullet trail
        this.ctx.strokeStyle = 'rgba(255, 255, 0, 0.5)';
        this.ctx.lineWidth = 2;
        this.ctx.beginPath();
        this.ctx.moveTo(x, y);
        this.ctx.lineTo(x - bullet.vx * 3, y - bullet.vy * 3);
        this.ctx.stroke();
    }
    
    createAbilityEffect(playerId, ability, x, y) {
        const player = this.players.get(playerId);
        if (!player) return;
        
        switch (ability) {
            case 'dash':
                // Create dash trail particles
                for (let i = 0; i < 15; i++) {
                    const angle = Math.random() * Math.PI * 2;
                    const speed = Math.random() * 4 + 2;
                    
                    this.abilityEffects.push({
                        x: x + (Math.random() - 0.5) * 30,
                        y: y + (Math.random() - 0.5) * 20,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed,
                        life: 1.0,
                        maxLife: 0.8,
                        size: Math.random() * 6 + 3,
                        color: '#00BFFF', // Deep sky blue
                        friction: 0.92
                    });
                }
                break;
                
            case 'grenade':
                // Create explosion particles
                for (let i = 0; i < 25; i++) {
                    const angle = Math.random() * Math.PI * 2;
                    const speed = Math.random() * 8 + 3;
                    
                    this.abilityEffects.push({
                        x: x,
                        y: y,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed,
                        life: 1.0,
                        maxLife: 1.2,
                        size: Math.random() * 8 + 4,
                        color: Math.random() > 0.5 ? '#FF4500' : '#FFD700', // Orange and gold
                        gravity: 0.05,
                        friction: 0.95
                    });
                }
                break;
                
            case 'shield':
                // Create shield activation particles
                for (let i = 0; i < 20; i++) {
                    const angle = (i / 20) * Math.PI * 2;
                    const radius = Math.random() * 30 + 25;
                    const speed = Math.random() * 2 + 1;
                    
                    this.abilityEffects.push({
                        x: x + Math.cos(angle) * radius,
                        y: y + Math.sin(angle) * radius,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed,
                        life: 1.0,
                        maxLife: 1.0,
                        size: Math.random() * 4 + 2,
                        color: '#32CD32', // Lime green
                        friction: 0.96
                    });
                }
                break;
                
            case 'medkit':
                // Create healing particles
                for (let i = 0; i < 18; i++) {
                    const angle = Math.random() * Math.PI * 2;
                    const speed = Math.random() * 3 + 1;
                    
                    this.abilityEffects.push({
                        x: x + (Math.random() - 0.5) * 20,
                        y: y + (Math.random() - 0.5) * 20,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed - 2, // Float upward
                        life: 1.0,
                        maxLife: 1.5,
                        size: Math.random() * 5 + 2,
                        color: '#00FF7F', // Spring green
                        gravity: -0.02, // Negative gravity for floating effect
                        friction: 0.98
                    });
                }
                break;
                
            case 'doubleJump':
                // Create jump boost particles
                for (let i = 0; i < 12; i++) {
                    const angle = Math.random() * Math.PI + Math.PI; // Downward spread
                    const speed = Math.random() * 5 + 2;
                    
                    this.abilityEffects.push({
                        x: x + (Math.random() - 0.5) * 15,
                        y: y + 10, // Start below player
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed,
                        life: 1.0,
                        maxLife: 0.6,
                        size: Math.random() * 4 + 2,
                        color: '#FFD700', // Gold
                        gravity: 0.03,
                        friction: 0.94
                    });
                }
                break;
        }
    }
    
    drawAbilityEffects() {
        for (const effect of this.abilityEffects) {
            const x = effect.x - this.camera.x;
            const y = effect.y - this.camera.y;
            const alpha = effect.life;
            
            this.ctx.save();
            this.ctx.globalAlpha = alpha;
            this.ctx.fillStyle = effect.color;
            this.ctx.beginPath();
            this.ctx.arc(x, y, effect.size * alpha, 0, Math.PI * 2);
            this.ctx.fill();
            
            // Add glow effect for certain abilities
            if (['dash', 'shield', 'medkit'].includes(effect.ability)) {
                this.ctx.shadowColor = effect.color;
                this.ctx.shadowBlur = 8;
                this.ctx.beginPath();
                this.ctx.arc(x, y, effect.size * alpha * 0.7, 0, Math.PI * 2);
                this.ctx.fill();
            }
            
            this.ctx.restore();
        }
    }
    
    drawUI() {
        // Draw crosshair
        this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
        this.ctx.lineWidth = 2;
        this.ctx.beginPath();
        this.ctx.moveTo(this.mousePos.x - 10, this.mousePos.y);
        this.ctx.lineTo(this.mousePos.x + 10, this.mousePos.y);
        this.ctx.moveTo(this.mousePos.x, this.mousePos.y - 10);
        this.ctx.lineTo(this.mousePos.x, this.mousePos.y + 10);
        this.ctx.stroke();
        
        // Draw game info
        this.ctx.fillStyle = 'white';
        this.ctx.font = '14px Arial';
        this.ctx.textAlign = 'left';
        this.ctx.fillText(`Players: ${this.players.size}`, 10, this.canvas.height - 80);
        this.ctx.fillText(`Bullets: ${this.bullets.size}`, 10, this.canvas.height - 60);
        
        // Draw ability controls
        this.ctx.fillText('Controls: Q-Dash, E-Grenade, R-Shield, F-Medkit', 10, this.canvas.height - 40);
        this.ctx.fillText('W/↑/Space-Jump (double jump in air)', 10, this.canvas.height - 20);
        
        // Draw tile legend
        this.ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        this.ctx.fillRect(this.canvas.width - 150, 10, 140, 120);
        
        this.ctx.fillStyle = 'white';
        this.ctx.font = '12px Arial';
        this.ctx.fillText('Tile Types:', this.canvas.width - 145, 30);
        
        let yOffset = 50;
        for (const [tileId, tile] of Object.entries(this.tileTypes)) {
            this.ctx.fillStyle = tile.color;
            this.ctx.fillRect(this.canvas.width - 145, yOffset - 10, 15, 15);
            
            this.ctx.fillStyle = 'white';
            this.ctx.fillText(tile.name, this.canvas.width - 125, yOffset);
            yOffset += 16;
        }
    }
    
    updateUI() {
        const player = this.players.get(this.localPlayer);
        if (player) {
            // Health bar
            const healthPercent = Math.max(0, player.health / 100);
            this.healthFill.style.width = `${healthPercent * 100}%`;
            
            // Stats
            this.scoreElement.textContent = player.score || 0;
            this.killsElement.textContent = player.kills || 0;
            this.deathsElement.textContent = player.deaths || 0;
        }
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
})