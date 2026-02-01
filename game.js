class Game {
    constructor() {
        this.socket = io();
        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');
        
        // Game state
        this.players = new Map();
        this.bullets = new Map();
        this.medkits = new Map();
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
        this.explosionParticles = [];
        this.healingParticles = [];
        this.grenadeTrails = [];
        this.bulletTrails = [];
        
        // Bullet-time system
        this.bulletTimeActive = false;
        this.bulletTimeEndTime = 0;
        this.bulletTimeTriggeredBy = null;
        
        // Abilities tracking
        this.abilities = {
            dash: { cooldown: 3000, lastUsed: 0 },
            grenade: { cooldown: 5000, lastUsed: 0 },
            shield: { cooldown: 8000, lastUsed: 0 },
            doubleJump: { used: false }
        };
        
        // Grenade trajectory preview
        this.showTrajectory = false;
        this.trajectoryPoints = [];
        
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
            
            // Update trajectory if showing
            if (this.showTrajectory) {
                this.updateGrenadeTrajectory();
            }
        });
        
        this.canvas.addEventListener('click', () => {
            this.shoot();
        });
        
        // Right click for grenade trajectory preview
        this.canvas.addEventListener('mousedown', (e) => {
            if (e.button === 2) { // Right click
                this.showTrajectory = true;
                this.updateGrenadeTrajectory();
            }
        });
        
        this.canvas.addEventListener('mouseup', (e) => {
            if (e.button === 2) { // Right click
                this.showTrajectory = false;
                this.trajectoryPoints = [];
            }
        });
        
        // Keyboard events
        document.addEventListener('keydown', (e) => {
            // Check if we're typing in an input field
            const activeElement = document.activeElement;
            const isTyping = activeElement && (activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA');
            
            // Only handle game controls when game is active AND not typing in inputs
            if (this.gameScreen.classList.contains('hidden') || isTyping) {
                return; // Don't interfere with login screen typing or input fields
            }
            
            this.keys[e.code] = true;
            
            // Ability keys (only trigger once per keypress)
            if (!this.keys[e.code + '_pressed']) {
                this.keys[e.code + '_pressed'] = true;
                
                if (e.code === 'KeyE') {
                    e.preventDefault();
                    this.useAbility('dash');
                }
                if (e.code === 'KeyQ') {
                    e.preventDefault();
                    this.useAbility('grenade');
                }
                if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
                    e.preventDefault();
                    this.useAbility('shield');
                }
                if (e.code === 'KeyF') {
                    e.preventDefault();
                    this.useAbility('medkit');
                }
            }
        });
        
        document.addEventListener('keyup', (e) => {
            // Check if we're typing in an input field
            const activeElement = document.activeElement;
            const isTyping = activeElement && (activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA');
            
            // Only handle game controls when game is active AND not typing in inputs
            if (this.gameScreen.classList.contains('hidden') || isTyping) {
                return;
            }
            
            this.keys[e.code] = false;
            this.keys[e.code + '_pressed'] = false;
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
            console.log(`Player used ${data.ability}!`);
            // Add visual effect for abilities
            this.createAbilityEffect(data.x, data.y, data.ability);
        });
        
        this.socket.on('grenade created', (grenade) => {
            this.bullets.set(grenade.id, grenade);
        });
        
        this.socket.on('explosion', (data) => {
            this.createExplosion(data.x, data.y, data.radius);
        });
        
        this.socket.on('medkit spawned', (medkit) => {
            this.medkits.set(medkit.id, medkit);
        });
        
        this.socket.on('medkit collected', (medkitId) => {
            const medkit = this.medkits.get(medkitId);
            if (medkit) {
                this.createHealingEffect(medkit.x, medkit.y);
                this.medkits.delete(medkitId);
            }
        });
        
        // Bullet-time system listeners
        this.socket.on('bullet time activated', (data) => {
            this.bulletTimeActive = true;
            this.bulletTimeEndTime = Date.now() + data.duration;
            this.bulletTimeTriggeredBy = data.triggeredBy;
            
            console.log('⏳ BULLET TIME ACTIVATED! Time slows down...');
            
            // Create dramatic visual effects
            this.createBulletTimeEffect();
        });
        
        this.socket.on('bullet time deactivated', () => {
            this.bulletTimeActive = false;
            this.bulletTimeTriggeredBy = null;
            console.log('⏰ Bullet time ended!');
        });
        
        this.socket.on('parry successful', (data) => {
            const player = this.players.get(data.playerId);
            if (player) {
                console.log('🛡️ Perfect parry by ' + player.name + '!');
                this.createParryEffect(data.x, data.y);
            }
        });
    }

    useAbility(ability) {
        if (!this.localPlayer || !this.players.has(this.localPlayer)) return;
        
        const player = this.players.get(this.localPlayer);
        if (!player || !player.alive) return;

        const now = Date.now();
        
        // Calculate angle towards mouse for dash and grenade
        const worldMouseX = this.mousePos.x + this.camera.x;
        const worldMouseY = this.mousePos.y + this.camera.y;
        const angle = Math.atan2(worldMouseY - player.y, worldMouseX - player.x);

        if (ability === 'medkit' && player.health < this.gameConfig.PLAYER_HEALTH) {
            this.socket.emit('use ability', { ability, angle });
            console.log('Used medkit!');
        } else if (ability === 'doubleJump') {
            // Double jump doesn't need cooldown check here, server handles it
            this.socket.emit('use ability', { ability, angle });
            console.log('Used double jump!');
        } else {
            // Check cooldown for other abilities
            const abilityData = this.abilities[ability];
            if (abilityData && now - abilityData.lastUsed > abilityData.cooldown) {
                abilityData.lastUsed = now;
                this.socket.emit('use ability', { ability, angle });
                console.log(`Used ${ability}!`);
            } else if (abilityData) {
                console.log(`${ability} on cooldown for ${Math.ceil((abilityData.cooldown - (now - abilityData.lastUsed)) / 1000)}s`);
            }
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
        
        // Jumping and double jump
        if (this.keys['KeyW'] || this.keys['ArrowUp'] || this.keys['Space']) {
            if (player.onGround) {
                jump = true;
                this.abilities.doubleJump.used = false; // Reset double jump when on ground
            } else if (!this.abilities.doubleJump.used && (this.keys['KeyW_pressed'] || this.keys['ArrowUp_pressed'] || this.keys['Space_pressed'])) {
                // Double jump only on key press, not hold
                this.useAbility('doubleJump');
                this.abilities.doubleJump.used = true;
                // Clear the pressed flags to prevent multiple double jumps
                this.keys['KeyW_pressed'] = false;
                this.keys['ArrowUp_pressed'] = false;
                this.keys['Space_pressed'] = false;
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
    
    updateGrenadeTrajectory() {
        if (!this.localPlayer || !this.gameConfig) return;
        
        const player = this.players.get(this.localPlayer);
        if (!player || !player.alive) return;
        
        const worldMouseX = this.mousePos.x + this.camera.x;
        const worldMouseY = this.mousePos.y + this.camera.y;
        const angle = Math.atan2(worldMouseY - player.y, worldMouseX - player.x);
        
        // Grenade initial velocity (matches server throwPower = 10)
        const throwPower = 10;
        const initialVx = Math.cos(angle) * throwPower;
        const initialVy = Math.sin(angle) * throwPower;
        
        // Calculate trajectory points
        this.trajectoryPoints = [];
        let x = player.x;
        let y = player.y;
        let vx = initialVx;
        let vy = initialVy;
        const gravity = 0.5; // Match server gravity
        
        for (let i = 0; i < 200; i++) { // More points for longer trajectories
            this.trajectoryPoints.push({ x: x, y: y });
            
            x += vx;
            y += vy;
            vy += gravity;
            
            // Stop if grenade would hit ground or go out of bounds
            if (y > this.gameConfig.WORLD_HEIGHT || x < 0 || x > this.gameConfig.WORLD_WIDTH) {
                break;
            }
            
            // Check collision with tiles (with bouncing simulation)
            const tileX = Math.floor(x / this.gameConfig.TILE_SIZE);
            const tileY = Math.floor(y / this.gameConfig.TILE_SIZE);
            
            if (this.worldMap[tileY] && this.worldMap[tileY][tileX] && this.worldMap[tileY][tileX] === 1) {
                // Simulate basic bouncing for trajectory preview
                if (Math.abs(vx) > Math.abs(vy)) {
                    vx *= -0.6; // Horizontal bounce
                } else {
                    vy *= -0.4; // Vertical bounce
                    vx *= 0.8; // Friction
                }
                
                // Add a few more bounced trajectory points
                for (let j = 0; j < 10 && Math.abs(vx) > 1; j++) {
                    x += vx;
                    y += vy;
                    vy += gravity;
                    this.trajectoryPoints.push({ x: x, y: y });
                }
                break;
            }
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
    
    createAbilityEffect(x, y, ability) {
        // Create enhanced visual effects for abilities
        switch(ability) {
            case 'dash':
                this.createDashParticles(x, y);
                break;
            case 'shield':
                this.createShieldParticles(x, y);
                break;
            case 'medkit':
                this.createHealingEffect(x, y);
                break;
            case 'doubleJump':
                this.createDoubleJumpParticles(x, y);
                break;
            case 'grenade':
                // Grenade explosion handled separately
                break;
        }
    }
    
    createDashParticles(x, y) {
        // Create golden dash trail particles
        for (let i = 0; i < 15; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 8 + 4;
            
            this.abilityEffects.push({
                x: x + (Math.random() - 0.5) * 40,
                y: y + (Math.random() - 0.5) * 40,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: 1.0,
                maxLife: 0.8,
                size: Math.random() * 6 + 3,
                color: Math.random() > 0.5 ? '#FFD700' : '#FFA500',
                type: 'dash'
            });
        }
    }
    
    createShieldParticles(x, y) {
        // Create blue shield energy particles
        for (let i = 0; i < 20; i++) {
            const angle = Math.random() * Math.PI * 2;
            const radius = Math.random() * 50 + 30;
            
            this.abilityEffects.push({
                x: x + Math.cos(angle) * radius,
                y: y + Math.sin(angle) * radius,
                vx: Math.cos(angle) * 2,
                vy: Math.sin(angle) * 2,
                life: 1.0,
                maxLife: 1.5,
                size: Math.random() * 4 + 2,
                color: Math.random() > 0.3 ? '#00BFFF' : '#87CEEB',
                type: 'shield'
            });
        }
    }
    
    createDoubleJumpParticles(x, y) {
        // Create white jump burst particles
        for (let i = 0; i < 12; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 6 + 3;
            
            this.abilityEffects.push({
                x: x,
                y: y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 3,
                life: 1.0,
                maxLife: 0.6,
                size: Math.random() * 5 + 2,
                color: Math.random() > 0.5 ? '#FFFFFF' : '#E0E0E0',
                type: 'doubleJump'
            });
        }
    }
    
    createHealingEffect(x, y) {
        // Create green healing particles
        for (let i = 0; i < 25; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 4 + 1;
            
            this.healingParticles.push({
                x: x + (Math.random() - 0.5) * 20,
                y: y + (Math.random() - 0.5) * 20,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 2,
                life: 1.0,
                maxLife: 1.2,
                size: Math.random() * 4 + 1,
                color: ['#00FF00', '#32CD32', '#90EE90'][Math.floor(Math.random() * 3)]
            });
        }
    }
    
    createGrenadeTrail(x, y) {
        // Create smoke trail particles for grenade
        for (let i = 0; i < 3; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 2 + 0.5;
            
            this.grenadeTrails.push({
                x: x + (Math.random() - 0.5) * 8,
                y: y + (Math.random() - 0.5) * 8,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed + 1,
                life: 1.0,
                maxLife: 0.8,
                size: Math.random() * 3 + 1,
                color: ['#666666', '#888888', '#AAAAAA'][Math.floor(Math.random() * 3)]
            });
        }
    }
    
    createExplosion(x, y, radius = 80) {
        // Create main explosion particles (larger and more numerous)
        for (let i = 0; i < 60; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 20 + 8;
            const distance = Math.random() * radius;
            
            this.explosionParticles.push({
                x: x + Math.cos(angle) * (distance * 0.2),
                y: y + Math.sin(angle) * (distance * 0.2),
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                gravity: 0.3,
                life: 1.0,
                maxLife: 2.0,
                size: Math.random() * 12 + 6,
                color: ['#FF4500', '#FF6500', '#FFB700', '#FF8C00', '#FF0000', '#FFFF00'][Math.floor(Math.random() * 6)],
                type: 'main'
            });
        }
        
        // Create secondary explosion sparks
        for (let i = 0; i < 40; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 25 + 10;
            
            this.explosionParticles.push({
                x: x,
                y: y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                gravity: 0.4,
                life: 1.0,
                maxLife: 1.8,
                size: Math.random() * 6 + 2,
                color: ['#FFFF00', '#FFA500', '#FF69B4', '#00FFFF'][Math.floor(Math.random() * 4)],
                type: 'spark'
            });
        }
        
        // Create smoke particles
        for (let i = 0; i < 25; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 8 + 3;
            
            this.explosionParticles.push({
                x: x + (Math.random() - 0.5) * 40,
                y: y + (Math.random() - 0.5) * 40,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 2,
                gravity: -0.1, // Smoke rises
                life: 1.0,
                maxLife: 3.0,
                size: Math.random() * 15 + 8,
                color: ['#666666', '#888888', '#555555', '#777777'][Math.floor(Math.random() * 4)],
                type: 'smoke'
            });
        }
        
        // Create explosion rings
        for (let ring = 0; ring < 3; ring++) {
            for (let i = 0; i < 20; i++) {
                const angle = (i / 20) * Math.PI * 2;
                const ringRadius = radius * (0.5 + ring * 0.3);
                const speed = 3 + ring;
                
                this.explosionParticles.push({
                    x: x + Math.cos(angle) * ringRadius,
                    y: y + Math.sin(angle) * ringRadius,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    gravity: 0.1,
                    life: 1.0,
                    maxLife: 1.5 - ring * 0.2,
                    size: Math.random() * 4 + 2,
                    color: ['#FF4500', '#FFB700', '#FF6500'][ring],
                    type: 'ring'
                });
            }
        }
        
        // Enhanced screen shake effect based on distance from player
        if (this.localPlayer && this.players.has(this.localPlayer)) {
            const player = this.players.get(this.localPlayer);
            const distance = Math.sqrt((x - player.x) ** 2 + (y - player.y) ** 2);
            const maxShakeDistance = 300;
            const shakeIntensity = Math.max(0, 1 - distance / maxShakeDistance);
            
            const shakeAmount = shakeIntensity * 25;
            this.camera.x += (Math.random() - 0.5) * shakeAmount;
            this.camera.y += (Math.random() - 0.5) * shakeAmount;
            
            // Create multiple shake frames for dramatic effect
            for (let i = 0; i < 5; i++) {
                setTimeout(() => {
                    const decay = 1 - (i / 5);
                    this.camera.x += (Math.random() - 0.5) * shakeAmount * decay;
                    this.camera.y += (Math.random() - 0.5) * shakeAmount * decay;
                }, i * 50);
            }
        }
    }
    
    createBulletTimeEffect() {
        // Create dramatic bullet-time activation particles around the screen
        for (let i = 0; i < 100; i++) {
            const angle = Math.random() * Math.PI * 2;
            const distance = Math.random() * 400 + 100;
            const centerX = this.canvas.width / 2 + this.camera.x;
            const centerY = this.canvas.height / 2 + this.camera.y;
            
            this.abilityEffects.push({
                x: centerX + Math.cos(angle) * distance,
                y: centerY + Math.sin(angle) * distance,
                vx: -Math.cos(angle) * 15,
                vy: -Math.sin(angle) * 15,
                life: 1.0,
                maxLife: 2.5,
                size: Math.random() * 8 + 4,
                color: ['#00BFFF', '#87CEEB', '#ADD8E6', '#B0E0E6'][Math.floor(Math.random() * 4)],
                type: 'bulletTime'
            });
        }
        
        // Create central burst effect
        for (let i = 0; i < 50; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 20 + 10;
            
            if (this.localPlayer && this.players.has(this.localPlayer)) {
                const player = this.players.get(this.localPlayer);
                this.abilityEffects.push({
                    x: player.x,
                    y: player.y,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    life: 1.0,
                    maxLife: 3.0,
                    size: Math.random() * 12 + 6,
                    color: ['#00FFFF', '#40E0D0', '#48D1CC', '#00CED1'][Math.floor(Math.random() * 4)],
                    type: 'bulletTimeBurst'
                });
            }
        }
    }
    
    createParryEffect(x, y) {
        // Create spectacular parry visual effect
        for (let i = 0; i < 80; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 25 + 15;
            
            this.abilityEffects.push({
                x: x,
                y: y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: 1.0,
                maxLife: 2.0,
                size: Math.random() * 10 + 5,
                color: ['#FFD700', '#FFA500', '#FFFF00', '#FF8C00'][Math.floor(Math.random() * 4)],
                type: 'parry'
            });
        }
        
        // Create shield ring effect
        for (let ring = 0; ring < 4; ring++) {
            for (let i = 0; i < 25; i++) {
                const angle = (i / 25) * Math.PI * 2;
                const radius = 30 + ring * 15;
                const speed = 8 + ring * 2;
                
                this.abilityEffects.push({
                    x: x + Math.cos(angle) * radius,
                    y: y + Math.sin(angle) * radius,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    life: 1.0,
                    maxLife: 1.5 + ring * 0.3,
                    size: Math.random() * 6 + 3,
                    color: ['#00BFFF', '#87CEEB', '#ADD8E6'][Math.floor(Math.random() * 3)],
                    type: 'parryRing'
                });
            }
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
            particle.vy += particle.gravity || 0;
            particle.life -= 1 / (particle.maxLife * 60);
            particle.vx *= 0.98; // Air resistance
            
            if (particle.life <= 0) {
                this.particles.splice(i, 1);
            }
        }
        
        // Update ability effect particles
        for (let i = this.abilityEffects.length - 1; i >= 0; i--) {
            const effect = this.abilityEffects[i];
            effect.x += effect.vx || 0;
            effect.y += effect.vy || 0;
            if (effect.vy !== undefined) effect.vy += 0.1; // Small gravity
            effect.life -= 1 / (effect.maxLife * 60);
            
            if (effect.life <= 0) {
                this.abilityEffects.splice(i, 1);
            }
        }
        
        // Update explosion particles
        for (let i = this.explosionParticles.length - 1; i >= 0; i--) {
            const particle = this.explosionParticles[i];
            particle.x += particle.vx;
            particle.y += particle.vy;
            particle.vy += particle.gravity;
            particle.life -= 1 / (particle.maxLife * 60);
            particle.vx *= 0.95; // Air resistance
            
            if (particle.life <= 0) {
                this.explosionParticles.splice(i, 1);
            }
        }
        
        // Update healing particles
        for (let i = this.healingParticles.length - 1; i >= 0; i--) {
            const particle = this.healingParticles[i];
            particle.x += particle.vx;
            particle.y += particle.vy;
            particle.life -= 1 / (particle.maxLife * 60);
            particle.vx *= 0.95;
            particle.vy *= 0.95;
            
            if (particle.life <= 0) {
                this.healingParticles.splice(i, 1);
            }
        }
        
        // Update grenade trail particles
        for (let i = this.grenadeTrails.length - 1; i >= 0; i--) {
            const particle = this.grenadeTrails[i];
            particle.x += particle.vx;
            particle.y += particle.vy;
            particle.life -= 1 / (particle.maxLife * 60);
            particle.vx *= 0.98;
            particle.vy *= 0.98;
            
            if (particle.life <= 0) {
                this.grenadeTrails.splice(i, 1);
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
        
        // Draw medkits
        for (const medkit of this.medkits.values()) {
            this.drawMedkit(medkit);
        }
        
        // Draw bullets
        for (const bullet of this.bullets.values()) {
            this.drawBullet(bullet);
        }
        
        // Draw all particles
        this.drawParticles();
        this.drawAbilityEffects();
        this.drawExplosionParticles();
        this.drawHealingParticles();
        this.drawGrenadeTrails();
        
        // Draw grenade trajectory
        if (this.showTrajectory && this.trajectoryPoints.length > 0) {
            this.drawGrenadeTrajectory();
        }
        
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
        
        if (bullet.type === 'grenade') {
            // Draw grenade as a larger, darker circle
            this.ctx.fillStyle = '#8B4513'; // Brown color for grenade
            this.ctx.beginPath();
            this.ctx.arc(x, y, 6, 0, Math.PI * 2);
            this.ctx.fill();
            
            // Add grenade details
            this.ctx.fillStyle = '#654321';
            this.ctx.beginPath();
            this.ctx.arc(x, y, 4, 0, Math.PI * 2);
            this.ctx.fill();
            
            // Add grenade pin/handle
            this.ctx.strokeStyle = '#FFD700';
            this.ctx.lineWidth = 2;
            this.ctx.beginPath();
            this.ctx.moveTo(x - 3, y - 6);
            this.ctx.lineTo(x + 3, y - 6);
            this.ctx.stroke();
            
            // Add grenade trail particles
            if (Math.random() < 0.3) {
                this.createGrenadeTrail(bullet.x, bullet.y);
            }
        } else {
            // Enhanced regular bullet with glow and trail effects
            this.ctx.save();
            
            // Bullet glow effect
            this.ctx.shadowColor = '#FFFF00';
            this.ctx.shadowBlur = 15;
            
            // Main bullet body
            this.ctx.fillStyle = '#FFFF00';
            this.ctx.beginPath();
            this.ctx.arc(x, y, 4, 0, Math.PI * 2);
            this.ctx.fill();
            
            // Inner bright core
            this.ctx.fillStyle = '#FFFFFF';
            this.ctx.beginPath();
            this.ctx.arc(x, y, 2, 0, Math.PI * 2);
            this.ctx.fill();
            
            this.ctx.restore();
            
            // Enhanced bullet trail with multiple segments and fading
            const trailLength = 8;
            for (let i = 0; i < trailLength; i++) {
                const trailX = x - bullet.vx * i * 0.8;
                const trailY = y - bullet.vy * i * 0.8;
                const alpha = (trailLength - i) / trailLength * 0.7;
                const size = (trailLength - i) / trailLength * 3;
                
                this.ctx.save();
                this.ctx.globalAlpha = alpha;
                this.ctx.fillStyle = '#FFFF00';
                this.ctx.shadowColor = '#FFFF00';
                this.ctx.shadowBlur = 8;
                this.ctx.beginPath();
                this.ctx.arc(trailX, trailY, size, 0, Math.PI * 2);
                this.ctx.fill();
                this.ctx.restore();
            }
            
            // Add streaking light effect during bullet time
            if (this.bulletTimeActive) {
                this.ctx.save();
                this.ctx.strokeStyle = 'rgba(0, 255, 255, 0.8)';
                this.ctx.lineWidth = 6;
                this.ctx.shadowColor = '#00FFFF';
                this.ctx.shadowBlur = 20;
                this.ctx.beginPath();
                this.ctx.moveTo(x, y);
                this.ctx.lineTo(x - bullet.vx * 15, y - bullet.vy * 15);
                this.ctx.stroke();
                this.ctx.restore();
            }
        }
    }
    
    drawUI() {
        // Draw enhanced crosshair with grenade indicator
        if (this.showTrajectory) {
            // Special crosshair when aiming grenade
            this.ctx.strokeStyle = 'rgba(255, 165, 0, 0.9)';
            this.ctx.lineWidth = 3;
            this.ctx.beginPath();
            this.ctx.arc(this.mousePos.x, this.mousePos.y, 15, 0, Math.PI * 2);
            this.ctx.stroke();
            
            this.ctx.strokeStyle = 'rgba(255, 69, 0, 0.8)';
            this.ctx.lineWidth = 2;
            this.ctx.beginPath();
            this.ctx.moveTo(this.mousePos.x - 8, this.mousePos.y);
            this.ctx.lineTo(this.mousePos.x + 8, this.mousePos.y);
            this.ctx.moveTo(this.mousePos.x, this.mousePos.y - 8);
            this.ctx.lineTo(this.mousePos.x, this.mousePos.y + 8);
            this.ctx.stroke();
            
            // Grenade aim text
            this.ctx.fillStyle = 'rgba(255, 165, 0, 0.9)';
            this.ctx.font = '12px Arial';
            this.ctx.textAlign = 'center';
            this.ctx.fillText('GRENADE AIM', this.mousePos.x, this.mousePos.y - 25);
        } else {
            // Normal crosshair
            this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
            this.ctx.lineWidth = 2;
            this.ctx.beginPath();
            this.ctx.moveTo(this.mousePos.x - 10, this.mousePos.y);
            this.ctx.lineTo(this.mousePos.x + 10, this.mousePos.y);
            this.ctx.moveTo(this.mousePos.x, this.mousePos.y - 10);
            this.ctx.lineTo(this.mousePos.x, this.mousePos.y + 10);
            this.ctx.stroke();
        }
        
        // Draw bullet-time indicator
        if (this.bulletTimeActive) {
            const remainingTime = Math.max(0, (this.bulletTimeEndTime - Date.now()) / 1000);
            const centerX = this.canvas.width / 2;
            const centerY = 60;
            
            // Background box
            this.ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
            this.ctx.fillRect(centerX - 150, centerY - 25, 300, 50);
            
            // Border with glow
            this.ctx.save();
            this.ctx.strokeStyle = '#00FFFF';
            this.ctx.lineWidth = 3;
            this.ctx.shadowColor = '#00FFFF';
            this.ctx.shadowBlur = 10;
            this.ctx.strokeRect(centerX - 150, centerY - 25, 300, 50);
            this.ctx.restore();
            
            // Title text
            this.ctx.fillStyle = '#00FFFF';
            this.ctx.font = 'bold 18px Arial';
            this.ctx.textAlign = 'center';
            this.ctx.shadowColor = '#00FFFF';
            this.ctx.shadowBlur = 5;
            this.ctx.fillText('⏳ BULLET TIME ⏳', centerX, centerY - 5);
            
            // Timer bar
            const barWidth = 250;
            const barHeight = 8;
            const progress = remainingTime / 5; // 5 second duration
            
            this.ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
            this.ctx.fillRect(centerX - barWidth/2, centerY + 10, barWidth, barHeight);
            
            this.ctx.fillStyle = '#00FFFF';
            this.ctx.shadowColor = '#00FFFF';
            this.ctx.shadowBlur = 8;
            this.ctx.fillRect(centerX - barWidth/2, centerY + 10, barWidth * progress, barHeight);
            
            // Timer text
            this.ctx.fillStyle = 'white';
            this.ctx.font = '12px Arial';
            this.ctx.shadowBlur = 0;
            this.ctx.fillText(`${remainingTime.toFixed(1)}s remaining`, centerX, centerY + 30);
            
            this.ctx.restore();
        }
        
        // Draw game info
        this.ctx.fillStyle = 'white';
        this.ctx.font = '14px Arial';
        this.ctx.textAlign = 'left';
        this.ctx.fillText(`Players: ${this.players.size}`, 10, this.canvas.height - 60);
        this.ctx.fillText(`Bullets: ${this.bullets.size}`, 10, this.canvas.height - 40);
        
        // Add bullet-time status to game info
        if (this.bulletTimeActive) {
            this.ctx.fillStyle = '#00FFFF';
            this.ctx.fillText('🔥 BULLET TIME ACTIVE', 10, this.canvas.height - 20);
        }
        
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
    
    drawMedkit(medkit) {
        const x = medkit.x - this.camera.x;
        const y = medkit.y - this.camera.y;
        
        // Medkit box
        this.ctx.fillStyle = "#FFFFFF";
        this.ctx.fillRect(x - 8, y - 8, 16, 16);
        
        // Red cross
        this.ctx.fillStyle = "#FF0000";
        this.ctx.fillRect(x - 6, y - 2, 12, 4);
        this.ctx.fillRect(x - 2, y - 6, 4, 12);
        
        // Glow effect
        this.ctx.save();
        this.ctx.globalAlpha = 0.3;
        this.ctx.shadowColor = "#00FF00";
        this.ctx.shadowBlur = 10;
        this.ctx.fillStyle = "#00FF00";
        this.ctx.beginPath();
        this.ctx.arc(x, y, 20, 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.restore();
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
            this.ctx.restore();
        }
    }
    
    drawExplosionParticles() {
        for (const particle of this.explosionParticles) {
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
    
    drawHealingParticles() {
        for (const particle of this.healingParticles) {
            const x = particle.x - this.camera.x;
            const y = particle.y - this.camera.y;
            const alpha = particle.life;
            
            this.ctx.save();
            this.ctx.globalAlpha = alpha;
            this.ctx.fillStyle = particle.color;
            this.ctx.beginPath();
            this.ctx.arc(x, y, particle.size * alpha, 0, Math.PI * 2);
            this.ctx.fill();
            
            // Add sparkle effect
            this.ctx.shadowColor = particle.color;
            this.ctx.shadowBlur = 5;
            this.ctx.fill();
            this.ctx.restore();
        }
    }
    
    drawGrenadeTrails() {
        for (const particle of this.grenadeTrails) {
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
    
    drawGrenadeTrajectory() {
        if (this.trajectoryPoints.length < 2) return;
        
        this.ctx.save();
        this.ctx.strokeStyle = 'rgba(255, 165, 0, 0.8)';
        this.ctx.lineWidth = 3;
        this.ctx.setLineDash([5, 5]);
        
        this.ctx.beginPath();
        
        for (let i = 0; i < this.trajectoryPoints.length; i++) {
            const point = this.trajectoryPoints[i];
            const x = point.x - this.camera.x;
            const y = point.y - this.camera.y;
            
            if (i === 0) {
                this.ctx.moveTo(x, y);
            } else {
                this.ctx.lineTo(x, y);
            }
        }
        
        this.ctx.stroke();
        
        // Draw trajectory points
        this.ctx.setLineDash([]);
        this.ctx.fillStyle = 'rgba(255, 165, 0, 0.6)';
        
        for (let i = 0; i < this.trajectoryPoints.length; i += 3) {
            const point = this.trajectoryPoints[i];
            const x = point.x - this.camera.x;
            const y = point.y - this.camera.y;
            
            this.ctx.beginPath();
            this.ctx.arc(x, y, 2, 0, Math.PI * 2);
            this.ctx.fill();
        }
        
        // Draw explosion preview at end point
        if (this.trajectoryPoints.length > 0) {
            const lastPoint = this.trajectoryPoints[this.trajectoryPoints.length - 1];
            const x = lastPoint.x - this.camera.x;
            const y = lastPoint.y - this.camera.y;
            
            this.ctx.strokeStyle = 'rgba(255, 69, 0, 0.6)';
            this.ctx.lineWidth = 2;
            this.ctx.beginPath();
            this.ctx.arc(x, y, 80, 0, Math.PI * 2); // Explosion radius preview
            this.ctx.stroke();
            
            this.ctx.fillStyle = 'rgba(255, 69, 0, 0.2)';
            this.ctx.fill();
        }
        
        this.ctx.restore();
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