const scoreElement = document.getElementById('score');
const startScreen = document.getElementById('startScreen');
const gameOverScreen = document.getElementById('gameOverScreen');
const finalScoreElement = document.getElementById('finalScore');
const startBtn = document.getElementById('startBtn');
const restartBtn = document.getElementById('restartBtn');
const gameContainer = document.getElementById('game-container');
const videoOverlay = document.getElementById('videoOverlay');
const introVideo = document.getElementById('introVideo');
const gameOverTitle = document.getElementById('gameOverTitle');
const gameOverMsg = document.getElementById('gameOverMsg');
const warningOverlay = document.getElementById('warningOverlay');

// New Home & Nav elements
const homeScreen = document.getElementById('homeScreen');
const preGameOverlay = document.getElementById('preGameOverlay');
const garageOverlay = document.getElementById('garageOverlay');
const toPreGameBtn = document.getElementById('toPreGameBtn');
const toGarageBtn = document.getElementById('toGarageBtn');
const toHomeBtn = document.getElementById('toHomeBtn');
const backToHomeFromPreBtn = document.getElementById('backToHomeFromPreBtn');
const startFinalBtn = document.getElementById('startFinalBtn');
const closeGarageBtn = document.getElementById('closeGarageBtn');
const coinVals = document.querySelectorAll('.coin-val');

// Key hints
const keyLeft = document.getElementById('key-left');
const keyRight = document.getElementById('key-right');
const keyUp = document.getElementById('key-up');
const keyDown = document.getElementById('key-down');

// Three.js Variables
let scene, camera, renderer, rearCamera, rearRenderer;
let playerCar;
let road;
let policeCars = [];
let scenery = [];
let isPlaying = false;
let score = 0;
let speed = 0;
let acceleration = 0.005; // Much slower acceleration
let friction = 0.985;
let maxSpeed = 1.2; // Much lower max speed
let minSpeed = 0.3; // Automatic cruise speed
let turnSpeed = 0.07;
let playerX = 0;
let frameCount = 0;
let noAccelTimer = 0;
let totalCoins = parseInt(localStorage.getItem('totalCoins')) || 0;
let ownedCars = JSON.parse(localStorage.getItem('ownedCars')) || ['golf'];
let selectedCarType = localStorage.getItem('selectedCarType') || 'golf';
let clock = new THREE.Clock();

// ─── Audio Engine ────────────────────────────────────────────────────────────
let audioCtx = null;
let engineOscillator = null;
let engineGain = null;
let sirenOscL = null, sirenOscH = null;
let sirenGainNode = null;
let sirenMixGain = null;
let audioStarted = false;

function initAudio() {
    if (audioStarted) return;
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();

    // ── Engine Sound ──────────────────────────────────────────────────────
    // Layer 1: fundamental rumble
    engineOscillator = audioCtx.createOscillator();
    engineOscillator.type = 'sawtooth';
    engineOscillator.frequency.value = 60;

    // Layer 2: harmonic overtone
    const engineOsc2 = audioCtx.createOscillator();
    engineOsc2.type = 'square';
    engineOsc2.frequency.value = 120;

    // Waveshaper for distortion (exhaust crackle)
    const distortion = audioCtx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 256 - 1;
        curve[i] = (Math.PI + 200) * x / (Math.PI + 200 * Math.abs(x));
    }
    distortion.curve = curve;

    engineGain = audioCtx.createGain();
    engineGain.gain.value = 0;

    const engineFilter = audioCtx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 800;

    engineOscillator.connect(distortion);
    engineOsc2.connect(distortion);
    distortion.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(audioCtx.destination);

    engineOscillator.start();
    engineOsc2.start();

    // ── Siren Sound ───────────────────────────────────────────────────────
    sirenGainNode = audioCtx.createGain();
    sirenGainNode.gain.value = 0;

    sirenMixGain = audioCtx.createGain();
    sirenMixGain.gain.value = 0.4;

    const sirenFilter = audioCtx.createBiquadFilter();
    sirenFilter.type = 'bandpass';
    sirenFilter.frequency.value = 900;
    sirenFilter.Q.value = 0.8;

    sirenOscL = audioCtx.createOscillator();
    sirenOscL.type = 'sine';
    sirenOscL.frequency.value = 700;  // Low tone (wee)

    sirenOscH = audioCtx.createOscillator();
    sirenOscH.type = 'sine';
    sirenOscH.frequency.value = 1100; // High tone (woo)

    sirenOscL.connect(sirenFilter);
    sirenOscH.connect(sirenFilter);
    sirenFilter.connect(sirenGainNode);
    sirenGainNode.connect(sirenMixGain);
    sirenMixGain.connect(audioCtx.destination);

    sirenOscL.start();
    sirenOscH.start();

    // Alternate siren pitches (wee-woo cycle every 0.35s)
    let sirenPhase = 0;
    setInterval(() => {
        if (!audioStarted || !sirenGainNode) return;
        sirenPhase = 1 - sirenPhase;
        const now = audioCtx.currentTime;
        sirenOscL.frequency.setTargetAtTime(sirenPhase === 0 ? 700 : 900, now, 0.1);
        sirenOscH.frequency.setTargetAtTime(sirenPhase === 0 ? 1100 : 850, now, 0.1);
    }, 350);

    audioStarted = true;
}

function startEngineSound() {
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    engineGain.gain.setTargetAtTime(0.18, now, 0.3);
}

function stopAllSounds() {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    engineGain.gain.setTargetAtTime(0, now, 0.4);
    sirenGainNode.gain.setTargetAtTime(0, now, 0.5);
}

function updateEngineSound(currentSpeed, maxSpd) {
    if (!engineOscillator || !audioCtx) return;
    const t = Math.max(0, Math.min(1, currentSpeed / maxSpd));
    const targetFreq = 55 + t * 220; // 55Hz(idle) ~ 275Hz(redline)
    engineOscillator.frequency.setTargetAtTime(targetFreq, audioCtx.currentTime, 0.05);
    const targetVol = 0.08 + t * 0.16;
    engineGain.gain.setTargetAtTime(targetVol, audioCtx.currentTime, 0.04);
}

function updateSirenSound(distanceToCop) {
    if (!sirenGainNode || !audioCtx) return;
    // Volume increases as police approaches (max at dist=2, zero at dist=60)
    const vol = Math.max(0, Math.min(1, 1 - (distanceToCop - 2) / 58));
    sirenGainNode.gain.setTargetAtTime(vol, audioCtx.currentTime, 0.1);
}
// ─────────────────────────────────────────────────────────────────────────────


// Input keys state
const keys = {
    ArrowLeft: false,
    ArrowRight: false,
    ArrowUp: false,
    ArrowDown: false,
    KeyA: false,
    KeyD: false,
    KeyW: false,
    KeyS: false
};
// Colors
const COLORS = {
    PORSCHE: 0xcccccc, // Silver
    POLICE: 0xffffff,
    SIGN: 0x006a4e
};

function init() {
    scene = new THREE.Scene();
    
    scene.background = new THREE.Color(0x05010a);
    scene.fog = new THREE.Fog(0x05010a, 50, 400);

    camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 3000);
    camera.position.set(0, 1.6, 5);
    camera.lookAt(0, 1, -10);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    const width = Math.max(gameContainer.clientWidth, 400);
    const height = width * (9/16);
    renderer.setSize(width, height);
    renderer.setPixelRatio(window.devicePixelRatio > 1 ? 2 : 1);
    renderer.shadowMap.enabled = true;
    gameContainer.appendChild(renderer.domElement);

    // Rearview Mirror Setup
    const mirrorElem = document.getElementById('rearview-mirror');
    rearRenderer = new THREE.WebGLRenderer({ antialias: true });
    rearRenderer.setSize(250, 70);
    mirrorElem.appendChild(rearRenderer.domElement);
    
    rearCamera = new THREE.PerspectiveCamera(60, 250 / 70, 0.1, 500);
    rearCamera.position.set(0, 1.2, 0); 
    rearCamera.rotation.y = Math.PI; 

    // Fallback Sky Color
    scene.background = new THREE.Color(0x87ceeb);
    scene.fog = new THREE.Fog(0x87ceeb, 100, 1000);

    // Guaranteed Real-Life Skybox (Skydome)
    const skyGeo = new THREE.SphereGeometry(800, 32, 32);
    const skyMat = new THREE.MeshBasicMaterial({ 
        side: THREE.BackSide,
        depthWrite: false
    });
    window.skydome = new THREE.Mesh(skyGeo, skyMat); // Make it global to access in animate
    scene.add(window.skydome);

    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    // Using a very stable, high-res desert highway image
    loader.load('https://images.unsplash.com/photo-1506744038136-46273834b3fb?q=80&w=2070&auto=format&fit=crop', 
        (texture) => {
            console.log("Sky texture loaded");
            skyMat.map = texture;
            skyMat.needsUpdate = true;
            // Also set as environment for reflections
            texture.mapping = THREE.EquirectangularReflectionMapping;
            scene.environment = texture;
        },
        undefined,
        (err) => console.error("Sky load failed", err)
    );

    // Natural Sunlight
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
    scene.add(ambientLight);

    const sunLight = new THREE.DirectionalLight(0xfff5e0, 1.3);
    sunLight.position.set(100, 200, 100);
    scene.add(sunLight);

    // Create Scenery
    createInitialScenery();

    // Wide American Highway
    const roadGeo = new THREE.PlaneGeometry(30, 100000);
    const roadMat = new THREE.MeshStandardMaterial({ 
        color: 0x444444,
        roughness: 0.9
    });
    road = new THREE.Mesh(roadGeo, roadMat);
    road.rotation.x = -Math.PI / 2;
    scene.add(road);

    // Lane Markings (Yellow center, White sides)
    const lineGeo = new THREE.PlaneGeometry(0.4, 100000);
    const yellowMat = new THREE.MeshBasicMaterial({color: 0xffcc00});
    const whiteMat = new THREE.MeshBasicMaterial({color: 0xffffff});
    
    const centerLine = new THREE.Mesh(lineGeo, yellowMat);
    centerLine.rotation.x = -Math.PI/2;
    centerLine.position.y = 0.02;
    scene.add(centerLine);

    const leftLine = new THREE.Mesh(lineGeo, whiteMat);
    leftLine.rotation.x = -Math.PI/2;
    leftLine.position.set(-14, 0.02, 0);
    scene.add(leftLine);

    const rightLine = leftLine.clone();
    rightLine.position.x = 14;
    scene.add(rightLine);

    // Road Markings
    for (let i = 0; i < 2000; i++) {
        const lineGeo = new THREE.PlaneGeometry(0.1, 4);
        const lineMat = new THREE.MeshBasicMaterial({ color: 0xaaaa00, transparent: true, opacity: 0.5 });
        const line = new THREE.Mesh(lineGeo, lineMat);
        line.rotation.x = -Math.PI / 2;
        line.position.set(-5.5, 0.01, -i * 10);
        scene.add(line);
        const line2 = line.clone();
        line2.position.set(5.5, 0.01, -i * 10);
        scene.add(line2);
    }

    // Player: Golf Mk1 Style (Square)
    playerCar = createGolfMk1();
    playerCar.position.set(0, 0.3, 0);
    scene.add(playerCar);

    // Initial UI Sync
    updateCoinsUI();
    updateGarageUI();

    // Navigation Listeners
    toPreGameBtn.addEventListener('click', () => {
        homeScreen.classList.add('hidden');
        openPreGameSelection();
    });

    toGarageBtn.addEventListener('click', () => {
        homeScreen.classList.add('hidden');
        updateGarageUI();
        garageOverlay.classList.remove('hidden');
        setTimeout(initGaragePreviews, 50); // Ensure DOM is ready
    });

    closeGarageBtn.addEventListener('click', () => {
        garageOverlay.classList.add('hidden');
        homeScreen.classList.remove('hidden');
        updateCoinsUI();
    });

    backToHomeFromPreBtn.addEventListener('click', () => {
        preGameOverlay.classList.add('hidden');
        homeScreen.classList.remove('hidden');
    });

    toHomeBtn.addEventListener('click', () => {
        gameOverScreen.classList.add('hidden');
        homeScreen.classList.remove('hidden');
    });

    startFinalBtn.addEventListener('click', () => {
        console.log("Ignition clicked - Starting Game");
        preGameOverlay.classList.add('hidden');
        homeScreen.classList.add('hidden'); 
        startGame();
    });

    restartBtn.addEventListener('click', () => {
        console.log("Restart clicked - Going to Pre-Game");
        gameOverScreen.classList.add('hidden');
        openPreGameSelection();
    });

    const mainHomeBtn = document.getElementById('mainHomeBtn');
    mainHomeBtn.addEventListener('click', () => {
        returnToHome();
    });

    updatePlayerCar();
}

function returnToHome() {
    console.log("Returning to Home");
    isPlaying = false;
    // Hide all overlays
    [homeScreen, preGameOverlay, garageOverlay, videoOverlay, gameOverScreen].forEach(el => el.classList.add('hidden'));
    // Show home
    homeScreen.classList.remove('hidden');
    updateCoinsUI();
}

function openPreGameSelection() {
    preGameOverlay.classList.remove('hidden');
    const list = document.getElementById('selection-list');
    list.innerHTML = '';
    
    ownedCars.forEach(car => {
        const card = document.createElement('div');
        card.className = `car-card ${selectedCarType === car ? 'selected' : ''}`;
        card.innerHTML = `
            <div class="car-preview">${car.toUpperCase()}</div>
            <button class="retro-btn select-btn">DRIVE THIS</button>
        `;
        card.querySelector('.select-btn').onclick = () => {
            selectedCarType = car;
            saveGameData();
            updatePlayerCar();
            preGameOverlay.classList.add('hidden');
            startGame();
        };
        list.appendChild(card);
    });
}

// Global key listeners moved outside init for robustness
window.addEventListener('keydown', (e) => {
    console.log("Key down: " + e.code);
    
    // Check if any overlay is visible for keyboard scrolling
    const activeOverlay = [garageOverlay, preGameOverlay, homeScreen].find(el => !el.classList.contains('hidden'));
    
    if (activeOverlay) {
        if (e.code === "ArrowDown" || e.code === "ArrowUp") {
            const scrollAmount = 120;
            activeOverlay.scrollBy({
                top: e.code === "ArrowDown" ? scrollAmount : -scrollAmount,
                behavior: 'smooth'
            });
            e.preventDefault(); // Prevent page scroll
            return; 
        }
    }

    if (e.code === "Escape") {
        returnToHome();
        return;
    }
    if (keys.hasOwnProperty(e.code)) keys[e.code] = true;
    if (e.key === "ArrowUp") keys.ArrowUp = true;
    if (e.key === "ArrowDown") keys.ArrowDown = true;
    if (e.key === "ArrowLeft") keys.ArrowLeft = true;
    if (e.key === "ArrowRight") keys.ArrowRight = true;
    if (e.key.toLowerCase() === "w") keys.KeyW = true;
    if (e.key.toLowerCase() === "a") keys.KeyA = true;
    if (e.key.toLowerCase() === "s") keys.KeyS = true;
    if (e.key.toLowerCase() === "d") keys.KeyD = true;
    updateKeyHints();
});

window.addEventListener('keyup', (e) => {
    if (keys.hasOwnProperty(e.code)) keys[e.code] = false;
    if (e.key === "ArrowUp") keys.ArrowUp = false;
    if (e.key === "ArrowDown") keys.ArrowDown = false;
    if (e.key === "ArrowLeft") keys.ArrowLeft = false;
    if (e.key === "ArrowRight") keys.ArrowRight = false;
    if (e.key.toLowerCase() === "w") keys.KeyW = false;
    if (e.key.toLowerCase() === "a") keys.KeyA = false;
    if (e.key.toLowerCase() === "s") keys.KeyS = false;
    if (e.key.toLowerCase() === "d") keys.KeyD = false;
    updateKeyHints();
});

function updatePlayerCar() {
    if (playerCar) scene.remove(playerCar);
    
    switch(selectedCarType) {
        case 'fiat': playerCar = createFiat500(); break;
        case 'silvia': playerCar = createSilvia(); break;
        case '180sx': playerCar = create180SX(); break;
        case 'alfa': playerCar = createAlfaRomeo(); break;
        case 'benz': playerCar = createBenz(); break;
        case '911': playerCar = create911(); break;
        case '356': playerCar = createPorsche356(); break;
        case 'f40': playerCar = createF40(); break;
        default: playerCar = createGolfMk1();
    }
    
    playerCar.position.set(playerX, 0.3, playerCar.position.z || 0);
    scene.add(playerCar);
}

function updateCoinsUI() {
    const totalDisplay = document.getElementById('totalCoins');
    if (totalDisplay) totalDisplay.innerText = totalCoins.toLocaleString();
    coinVals.forEach(el => el.innerText = "$ " + totalCoins.toLocaleString());
}

function saveGameData() {
    localStorage.setItem('totalCoins', totalCoins.toString());
    localStorage.setItem('ownedCars', JSON.stringify(ownedCars));
    localStorage.setItem('selectedCarType', selectedCarType);
    updateCoinsUI();
}

let garagePreviewsInitialized = false;
function initGaragePreviews() {
    if (garagePreviewsInitialized) return;
    
    const cars = {
        'golf': createGolfMk1,
        'fiat': createFiat500,
        'silvia': createSilvia,
        '180sx': create180SX,
        'alfa': createAlfaRomeo,
        'benz': createBenz,
        '911': create911,
        '356': create356,
        'f40': createF40
    };

    Object.keys(cars).forEach(carId => {
        const container = document.getElementById(`preview-${carId}`);
        if (!container) return;
        
        const width = container.clientWidth || 150;
        const height = container.clientHeight || 120;
        
        const pScene = new THREE.Scene();
        const pCamera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
        pCamera.position.set(3, 2, 5);
        pCamera.lookAt(0, 0, 0);
        
        const pRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        pRenderer.setSize(width, height);
        pRenderer.setPixelRatio(window.devicePixelRatio);
        container.appendChild(pRenderer.domElement);
        
        const pAmbient = new THREE.AmbientLight(0xffffff, 0.4);
        pScene.add(pAmbient);
        
        const pKey = new THREE.DirectionalLight(0xffffff, 1.0);
        pKey.position.set(5, 5, 5);
        pScene.add(pKey);

        const pRim = new THREE.DirectionalLight(0x00ffff, 0.6);
        pRim.position.set(-5, 2, -5);
        pScene.add(pRim);

        const pFill = new THREE.PointLight(0xff00ff, 0.4);
        pFill.position.set(0, -2, 2);
        pScene.add(pFill);
        
        const carModel = cars[carId]();
        pScene.add(carModel);
        
        function animatePreview() {
            if (garageOverlay.classList.contains('hidden')) return;
            requestAnimationFrame(animatePreview);
            carModel.rotation.y += 0.01;
            pRenderer.render(pScene, pCamera);
        }
        animatePreview();
    });
    
    garagePreviewsInitialized = true;
}
function createInitialScenery() {
    for (let i = 0; i < 50; i++) {
        spawnBuilding(-i * 40);
    }
}

function createLicensePlate() {
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 128, 64);
    ctx.strokeStyle = '#003366'; ctx.lineWidth = 4; ctx.strokeRect(4, 4, 120, 56);
    ctx.fillStyle = '#ff0000'; ctx.font = 'bold 16px Arial'; ctx.textAlign = 'center';
    ctx.fillText('California', 64, 20);
    ctx.fillStyle = '#000000'; ctx.font = 'bold 32px Arial';
    ctx.fillText('NEON 99', 64, 52);
    const tex = new THREE.CanvasTexture(canvas);
    return new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.2), new THREE.MeshBasicMaterial({map: tex}));
}

function createEmblem(color = 0xffd700) {
    const group = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.01, 8, 16), new THREE.MeshStandardMaterial({color: color, metalness: 1}));
    group.add(ring);
    const center = new THREE.Mesh(new THREE.CircleGeometry(0.03, 16), new THREE.MeshStandardMaterial({color: color, metalness: 1}));
    group.add(center);
    return group;
}

function spawnBuilding(z) {
    const side = Math.random() > 0.5 ? 1 : -1;
    const group = new THREE.Group();
    const type = Math.random();
    const mat = new THREE.MeshStandardMaterial({color: 0x888888, roughness: 0.8});

    if (type < 0.4) {
        // Billboard with real-looking image (simulated)
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 10), mat);
        pole.position.y = 5; group.add(pole);
        const board = new THREE.Mesh(new THREE.BoxGeometry(8, 4.5, 0.5), mat);
        board.position.y = 10; group.add(board);
        const ad = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 4.3), new THREE.MeshBasicMaterial({color: Math.random() * 0xffffff}));
        ad.position.set(0, 10, 0.26); group.add(ad);
    } else if (type < 0.7) {
        // Palm Tree
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.4, 12, 8), new THREE.MeshStandardMaterial({color: 0x5a3a22}));
        trunk.position.y = 6; group.add(trunk);
        for(let i=0; i<10; i++) {
            const leaf = new THREE.Mesh(new THREE.BoxGeometry(5, 0.1, 0.8), new THREE.MeshStandardMaterial({color: 0x1a5a1a}));
            leaf.position.y = 12; leaf.rotation.set(Math.random()*0.5, (i/10)*Math.PI*2, 0); group.add(leaf);
        }
    } else {
        // Road Sign
        const gantry = new THREE.Group();
        const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.4, 15, 0.4), new THREE.MeshStandardMaterial({color:0x555555}));
        p1.position.set(-15, 7.5, 0); gantry.add(p1);
        const p2 = p1.clone(); p2.position.x = 15; gantry.add(p2);
        const beam = new THREE.Mesh(new THREE.BoxGeometry(30, 0.5, 0.5), new THREE.MeshStandardMaterial({color:0x555555}));
        beam.position.y = 14; gantry.add(beam);
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(8, 5), new THREE.MeshBasicMaterial({color: 0x006633}));
        sign.position.set(6, 11, 0.3); gantry.add(sign);
        group.add(gantry);
    }

    group.position.set(side * 22, 0, z);
    scene.add(group);
    scenery.push(group);
}

function updateGarageUI() {
    updateCoinsUI();
    const cars = {
        'golf': 0, 'fiat': 20000, 'silvia': 45000, '180sx': 60000, 
        'alfa': 90000, 'benz': 150000, '911': 250000, '356': 400000, 'f40': 1000000
    };
    
    Object.keys(cars).forEach(car => {
        const card = document.getElementById(`card-${car}`);
        const btnSelect = document.getElementById(`btn-select-${car}`);
        const btnBuy = document.getElementById(`btn-buy-${car}`);
        if (!card) return;

        card.classList.remove('selected');
        if (selectedCarType === car) card.classList.add('selected');

        if (ownedCars.includes(car)) {
            if (btnBuy) btnBuy.classList.add('hidden');
            if (btnSelect) {
                btnSelect.classList.remove('hidden');
                btnSelect.onclick = () => {
                    selectedCarType = car;
                    saveGameData();
                    updatePlayerCar();
                    updateGarageUI();
                };
            }
        } else {
            if (btnSelect) btnSelect.classList.add('hidden');
            if (btnBuy) {
                btnBuy.classList.remove('hidden');
                btnBuy.onclick = () => buyCar(car, cars[car]);
            }
        }
    });
}

function buyCar(type, price) {
    if (totalCoins >= price) {
        totalCoins -= price;
        ownedCars.push(type);
        saveGameData();
        updateGarageUI();
        alert(type.toUpperCase() + " Purchased!");
    } else {
        alert("Not enough coins!");
    }
}

function createGolfMk1() {
    const group = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xc8e6c9, metalness: 0.6, roughness: 0.1, clearcoat: 1.0 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x111122, metalness: 0.5, roughness: 0, transparent: true, opacity: 0.6 });
    const black = new THREE.MeshStandardMaterial({ color: 0x111111 });
    const chrome = new THREE.MeshPhysicalMaterial({ color: 0xeeeeee, metalness: 1.0, roughness: 0.05 });

    // 1. MAIN SILL/CHASSIS
    const sill = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.28, 2.3), mat);
    sill.position.y = 0.18; group.add(sill);

    // 2. FRONT FENDERS (arched)
    const ffGeo = new THREE.SphereGeometry(0.32, 16, 12);
    const ffl = new THREE.Mesh(ffGeo, mat); ffl.scale.set(0.7, 0.9, 1.4); ffl.position.set(-0.48, 0.22, -0.72); group.add(ffl);
    const ffr = ffl.clone(); ffr.position.x = 0.48; group.add(ffr);

    // 3. REAR FENDERS
    const rfl = new THREE.Mesh(ffGeo, mat); rfl.scale.set(0.7, 0.9, 1.3); rfl.position.set(-0.48, 0.22, 0.72); group.add(rfl);
    const rfr = rfl.clone(); rfr.position.x = 0.48; group.add(rfr);

    // 4. HOOD (sloped forward)
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.12, 0.75), mat);
    hood.rotation.x = 0.18; hood.position.set(0, 0.38, -0.85); group.add(hood);

    // 5. CABIN (Mk1 square greenhouse)
    const cabinBase = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.08, 1.2), mat);
    cabinBase.position.set(0, 0.48, 0.08); group.add(cabinBase);
    const cabinBody = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.38, 1.05), glassMat);
    cabinBody.position.set(0, 0.67, 0.08); group.add(cabinBody);

    // Windshield pillar
    const apl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.05), mat);
    apl.rotation.z = 0.25; apl.position.set(-0.43, 0.65, -0.45); group.add(apl);
    const apr = apl.clone(); apr.position.x = 0.43; apr.rotation.z = -0.25; group.add(apr);

    // 6. ROOF
    const roof = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 1.05), mat);
    roof.position.set(0, 0.87, 0.1); group.add(roof);

    // 7. FRONT BUMPER & GRILLE
    const bumperF = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.18, 0.1), chrome);
    bumperF.position.set(0, 0.18, -1.2); group.add(bumperF);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.14, 0.06), black);
    grille.position.set(0, 0.28, -1.22); group.add(grille);

    // 8. HEADLIGHTS (rectangular Mk1 style)
    const hlMat = new THREE.MeshStandardMaterial({color: 0xffffff, emissive: 0xffffaa, emissiveIntensity: 0.5});
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.06), hlMat);
    hl.position.set(-0.34, 0.3, -1.22); group.add(hl);
    const hr = hl.clone(); hr.position.x = 0.34; group.add(hr);

    // 9. TAIL LIGHTS
    const tlMat = new THREE.MeshStandardMaterial({color: 0xff2200, emissive: 0xff2200, emissiveIntensity: 0.4});
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.06), tlMat);
    tl.position.set(-0.32, 0.28, 1.17); group.add(tl);
    const tr = tl.clone(); tr.position.x = 0.32; group.add(tr);

    // 10. VW BADGE
    const badge = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), new THREE.MeshStandardMaterial({color:0xcccccc, metalness:1}));
    badge.position.set(0, 0.3, -1.24); group.add(badge);

    addWheels(group, 0.54, 0.72);
    return group;
}

function createFiat500() {
    const group = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xffeb3b, metalness: 0.4, roughness: 0.1, clearcoat: 1.0 });
    const chrome = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1.0, roughness: 0.05 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x111111 });

    // 1. MAIN CHASSIS (Bottom part)
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.4, 1.8), mat);
    base.position.y = 0.25; group.add(base);

    // 2. SCULPTED FENDERS (4 individual arches)
    const fGeo = new THREE.SphereGeometry(0.35, 16, 12);
    const fl = new THREE.Mesh(fGeo, mat); fl.scale.set(0.8, 1, 1.3); fl.position.set(-0.45, 0.25, -0.7); group.add(fl);
    const fr = fl.clone(); fr.position.x = 0.45; group.add(fr);
    const rl = fl.clone(); rl.position.z = 0.7; group.add(rl);
    const rr = rl.clone(); rr.position.x = 0.45; group.add(rr);

    // 3. FRONT HOOD (Tapered & Sloped)
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.2, 0.6), mat);
    hood.position.set(0, 0.45, -0.7); hood.rotation.x = -0.2; group.add(hood);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), mat);
    nose.scale.set(1.9, 0.7, 0.5); nose.position.set(0, 0.35, -0.9); group.add(nose);

    // 4. CABIN & PILLARS
    const cabinBody = new THREE.Mesh(new THREE.SphereGeometry(0.52, 24, 16), mat);
    cabinBody.scale.set(1.7, 0.9, 1.4); cabinBody.position.set(0, 0.7, 0.1); group.add(cabinBody);
    
    // Canvas Top
    const canvas = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.05, 0.8), rubber);
    canvas.position.set(0, 1.15, 0.2); group.add(canvas);

    // 5. EXTERIOR DETAILS
    // Chrome Bumpers
    const bGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.2, 12);
    const fb = new THREE.Mesh(bGeo, chrome); fb.rotation.z = Math.PI/2; fb.position.set(0, 0.22, -1.15); group.add(fb);
    const rb = fb.clone(); rb.position.z = 1.15; group.add(rb);

    // Headlights
    const hlGroup = new THREE.Group();
    hlGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.02, 8, 24), chrome));
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), new THREE.MeshStandardMaterial({color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.3}));
    lens.scale.set(1, 1, 0.5); hlGroup.add(lens);
    hlGroup.position.set(-0.35, 0.48, -1.05); group.add(hlGroup);
    const hrGroup = hlGroup.clone(); hrGroup.position.x = 0.35; group.add(hrGroup);

    // Mustache
    const mustache = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.04), chrome);
    mustache.position.set(0, 0.35, -1.15); group.add(mustache);

    addWheels(group, 0.45, 0.65);
    return group;
}

function createSilvia() {
    const group = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xf5f5f5, metalness: 0.75, roughness: 0.05, clearcoat: 1.0 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0a0a1a, transparent: true, opacity: 0.55, roughness: 0, metalness: 0.8 });
    const black = new THREE.MeshStandardMaterial({ color: 0x0a0a0a });
    const lMat = new THREE.MeshStandardMaterial({color:0xffffff, emissive:0xffffee, emissiveIntensity:0.6});

    // 1. LOW SILL
    const sill = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.22, 2.75), mat);
    sill.position.y = 0.16; group.add(sill);

    // 2. FRONT FENDERS (flared)
    const fGeo = new THREE.SphereGeometry(0.3, 16, 12);
    [-0.52, 0.52].forEach(x => {
        const f = new THREE.Mesh(fGeo, mat); f.scale.set(0.7, 1.0, 1.5); f.position.set(x, 0.2, -0.82); group.add(f);
    });
    // REAR FENDERS (wider)
    [-0.54, 0.54].forEach(x => {
        const f = new THREE.Mesh(fGeo, mat); f.scale.set(0.8, 1.0, 1.5); f.position.set(x, 0.2, 0.85); group.add(f);
    });

    // 3. HOOD (flat + sloping nose)
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.95), mat);
    hood.rotation.x = 0.08; hood.position.set(0, 0.34, -0.8); group.add(hood);
    const noseSlope = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.14, 0.35), mat);
    noseSlope.rotation.x = 0.3; noseSlope.position.set(0, 0.26, -1.22); group.add(noseSlope);

    // 4. CABIN (fastback)
    const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.07, 1.35), mat);
    cabinFloor.position.set(0, 0.47, 0.12); group.add(cabinFloor);
    const cabinGlass = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.38, 1.28), glassMat);
    cabinGlass.position.set(0, 0.66, 0.12); group.add(cabinGlass);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(0.93, 0.06, 1.28), mat);
    roof.position.set(0, 0.85, 0.12); group.add(roof);

    // A-pillar slant
    const apl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.06), mat);
    apl.rotation.z = 0.35; apl.position.set(-0.44, 0.64, -0.5); group.add(apl);
    const apr = apl.clone(); apr.position.x = 0.44; apr.rotation.z = -0.35; group.add(apr);

    // 5. S15 SHARP ANGLED HEADLIGHTS
    const hlBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.08), black);
    hlBase.rotation.y = 0.45; hlBase.position.set(-0.4, 0.3, -1.32); group.add(hlBase);
    const hlLens = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.07, 0.06), lMat);
    hlLens.rotation.y = 0.45; hlLens.position.set(-0.4, 0.3, -1.35); group.add(hlLens);
    const hrBase = hlBase.clone(); hrBase.rotation.y = -0.45; hrBase.position.set(0.4, 0.3, -1.32); group.add(hrBase);
    const hrLens = hlLens.clone(); hrLens.rotation.y = -0.45; hrLens.position.set(0.4, 0.3, -1.35); group.add(hrLens);

    // 6. FRONT BUMPER
    const bumperF = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.2, 0.12), black);
    bumperF.position.set(0, 0.18, -1.38); group.add(bumperF);
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.08), black);
    intake.position.set(0, 0.12, -1.42); group.add(intake);

    // 7. REAR WING
    const wsL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.28), mat);
    wsL.position.set(-0.52, 0.55, 1.18); group.add(wsL);
    const wsR = wsL.clone(); wsR.position.x = 0.52; group.add(wsR);
    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.04, 0.38), mat);
    wingBlade.position.set(0, 0.65, 1.18); group.add(wingBlade);

    // 8. TAIL LIGHTS (S15 distinctive strip)
    const tlMat = new THREE.MeshStandardMaterial({color:0xff2200, emissive:0xff2200, emissiveIntensity:0.5});
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.07), tlMat);
    tl.position.set(-0.36, 0.32, 1.4); group.add(tl);
    const tr = tl.clone(); tr.position.x = 0.36; group.add(tr);

    addWheels(group, 0.62, 0.9);
    return group;
}

function create180SX() {
    const group = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xff5722, metalness: 0.7, roughness: 0.05, clearcoat: 1.0 });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x111111 });

    // 1. WEDGE BODY (Flat Nose)
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.25, 2.7), mat);
    lowerBody.position.y = 0.2; group.add(lowerBody);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.15, 1.2), mat);
    hood.position.set(0, 0.35, -0.7); group.add(hood);

    // 2. POP-UP HEADLIGHTS (Open position)
    const popUpGroup = new THREE.Group();
    const cover = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.05, 0.4), mat);
    cover.position.y = 0.1;
    popUpGroup.add(cover);
    const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.2), new THREE.MeshStandardMaterial({color:0xffffff, emissive:0xffffff}));
    lens.position.set(0, 0.05, -0.21);
    popUpGroup.add(lens);
    
    popUpGroup.rotation.x = -0.3; // Angled up
    popUpGroup.position.set(-0.35, 0.4, -0.85);
    group.add(popUpGroup);
    
    const popUpGroupR = popUpGroup.clone();
    popUpGroupR.position.x = 0.35;
    group.add(popUpGroupR);

    // 3. FASTBACK CABIN
    const cabinTop = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.35, 0.8), new THREE.MeshPhysicalMaterial({color:0x111111, metalness:1}));
    cabinTop.position.set(0, 0.6, 0); group.add(cabinTop);
    
    // Sloping Rear Glass
    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 1.2), new THREE.MeshPhysicalMaterial({color:0x111111, metalness:1}));
    rearGlass.rotation.x = -0.5;
    rearGlass.position.set(0, 0.5, 0.8); group.add(rearGlass);

    // 4. KOUKI TAIL LIGHTS (Round)
    const tailBase = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.2, 0.1), blackMat);
    tailBase.position.set(0, 0.3, 1.35); group.add(tailBase);
    const lightGeo = new THREE.SphereGeometry(0.06, 12, 12);
    const redLight = new THREE.Mesh(lightGeo, new THREE.MeshStandardMaterial({color: 0xff0000, emissive: 0xff0000}));
    [-0.38, -0.25, 0.25, 0.38].forEach(x => {
        const l = redLight.clone(); l.position.set(x, 0.3, 1.38); group.add(l);
    });

    // 5. REAR SPOILER
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.04, 0.4), mat);
    wing.position.set(0, 0.5, 1.3); group.add(wing);

    // Front Bumper Intakes
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.1), blackMat);
    intake.position.set(0, 0.15, -1.35); group.add(intake);

    addWheels(group, 0.6, 0.9);
    return group;
}

function createAlfaRomeo() {
    const group = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xcc2200, metalness: 0.65, roughness: 0.08, clearcoat: 1.0 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x060610, transparent: true, opacity: 0.55, roughness: 0, metalness: 0.7 });
    const chrome = new THREE.MeshPhysicalMaterial({ color: 0xeeeeee, metalness: 1.0, roughness: 0.05 });
    const black = new THREE.MeshStandardMaterial({ color: 0x0a0a0a });

    // 1. SILL
    const sill = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.26, 2.45), mat);
    sill.position.y = 0.18; group.add(sill);

    // 2. FENDERS
    const fGeo = new THREE.SphereGeometry(0.3, 16, 12);
    [-0.5, 0.5].forEach(x => {
        const ff = new THREE.Mesh(fGeo, mat); ff.scale.set(0.65, 0.95, 1.35); ff.position.set(x, 0.22, -0.78); group.add(ff);
        const rf = new THREE.Mesh(fGeo, mat); rf.scale.set(0.65, 0.95, 1.3); rf.position.set(x, 0.22, 0.75); group.add(rf);
    });

    // 3. HOOD (Alfa low wedge)
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.12, 0.8), mat);
    hood.rotation.x = 0.12; hood.position.set(0, 0.36, -0.82); group.add(hood);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.18, 0.45), mat);
    nose.rotation.x = 0.25; nose.position.set(0, 0.28, -1.1); group.add(nose);

    // 4. CABIN (fastback coupe)
    const cabinBase = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 1.3), mat);
    cabinBase.position.set(0, 0.46, 0.2); group.add(cabinBase);
    const cabinGlass = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.4, 1.2), glassMat);
    cabinGlass.position.set(0, 0.66, 0.22); group.add(cabinGlass);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.06, 1.18), mat);
    roof.position.set(0, 0.86, 0.22); group.add(roof);
    // A-pillar
    const apl = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.44, 0.05), mat);
    apl.rotation.z = 0.3; apl.position.set(-0.42, 0.64, -0.42); group.add(apl);
    const apr = apl.clone(); apr.position.x = 0.42; apr.rotation.z = -0.3; group.add(apr);

    // 5. ALFA SCUDETTO GRILLE (shield shape)
    const shieldOuter = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.38, 0.08), chrome);
    shieldOuter.position.set(0, 0.28, -1.26); group.add(shieldOuter);
    const shieldInner = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.06), black);
    shieldInner.position.set(0, 0.28, -1.28); group.add(shieldInner);

    // 6. FOUR ROUND HEADLIGHTS
    const hlMat = new THREE.MeshStandardMaterial({color:0xffffff, emissive:0xffffcc, emissiveIntensity:0.5});
    const hlRing = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.015, 8, 20), chrome);
    const hlLens = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 12), hlMat);
    hlLens.scale.z = 0.4;
    [-0.29, -0.41].forEach((x, i) => {
        const r = hlRing.clone(); r.position.set(x, 0.33, -1.18); r.rotation.y = Math.PI/2; group.add(r);
        const l = hlLens.clone(); l.position.set(x, 0.33, -1.2); group.add(l);
    });
    [0.29, 0.41].forEach((x, i) => {
        const r = hlRing.clone(); r.position.set(x, 0.33, -1.18); r.rotation.y = Math.PI/2; group.add(r);
        const l = hlLens.clone(); l.position.set(x, 0.33, -1.2); group.add(l);
    });

    // 7. FRONT BUMPER
    const bumperF = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.18, 0.1), chrome);
    bumperF.position.set(0, 0.18, -1.25); group.add(bumperF);

    // 8. TAIL
    const tlMat = new THREE.MeshStandardMaterial({color:0xff2200, emissive:0xff1100, emissiveIntensity:0.4});
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.07), tlMat);
    tl.position.set(-0.32, 0.3, 1.23); group.add(tl);
    const tr = tl.clone(); tr.position.x = 0.32; group.add(tr);

    addWheels(group, 0.54, 0.8);
    return group;
}
function createBenz() {
    const group = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: 0x1a1a1a, metalness: 0.4, roughness: 0.1, clearcoat: 1.0 });
    const chrome = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1.0, roughness: 0.05 });
    const black = new THREE.MeshStandardMaterial({color: 0x050505});

    // 1. BOX BODY
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.65, 2.6), mat);
    body.position.y = 0.45; group.add(body);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.75, 1.8), mat);
    cabin.position.set(0, 1.1, 0.15); group.add(cabin);

    // 2. EXTERNAL HINGES (Iconic G-Class detail)
    const hingeGeo = new THREE.BoxGeometry(0.04, 0.08, 0.04);
    for(let i=0; i<2; i++) {
        const h1 = new THREE.Mesh(hingeGeo, black); h1.position.set(-0.62, 0.6 + i*0.3, 0.2); group.add(h1);
        const h2 = h1.clone(); h2.position.z = -0.5; group.add(h2);
    }

    // 3. SIDE EXHAUST (AMG Style)
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.2), chrome);
    pipe.rotation.z = Math.PI/2; pipe.position.set(-0.6, 0.2, 0.4); group.add(pipe);
    const pipe2 = pipe.clone(); pipe2.position.z = 0.5; group.add(pipe2);

    // 4. FRONT GRILLE & INDICATORS
    const grill = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.3, 0.05), black);
    grill.position.set(0, 0.45, -1.31); group.add(grill);
    
    const turn = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.05, 0.2), new THREE.MeshStandardMaterial({color: 0xffaa00}));
    turn.position.set(-0.55, 0.82, -1.0); group.add(turn);
    const turnR = turn.clone(); turnR.position.x = 0.55; group.add(turnR);

    // 5. SPARE TIRE & PLATE
    const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.2), mat);
    spare.rotation.x = Math.PI/2; spare.position.set(0, 1.0, 1.15); group.add(spare);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.05, 32), chrome);
    ring.rotation.x = Math.PI/2; ring.position.set(0, 1.0, 1.25); group.add(ring);

    const plate = createLicensePlate(); plate.rotation.y = Math.PI; plate.position.set(0, 0.5, 1.15); group.add(plate);

    addWheels(group, 0.7, 1.0);
    return group;
}

function createF40() {
    const group = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xff0000, metalness: 0.8, roughness: 0.05, clearcoat: 1.0 });
    const black = new THREE.MeshStandardMaterial({ color: 0x111111 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, roughness: 0, metalness: 1 });

    // 1. COMPLEX FLAT BODY
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.25, 3.2), mat);
    base.position.y = 0.15; group.add(base);

    const mid = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.35, 1.8), mat);
    mid.position.y = 0.35; group.add(mid);

    // 2. TRANSPARENT ENGINE COVER & ENGINE
    const engineCover = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.05, 1.1), glass);
    engineCover.position.set(0, 0.5, 0.7); group.add(engineCover);
    
    const engine = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, 0.7), new THREE.MeshStandardMaterial({color:0x444444, metalness:1}));
    engine.position.set(0, 0.25, 0.7); group.add(engine);

    // 3. NACA DUCTS & VENTS
    const duct = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.4), black);
    duct.position.set(-0.35, 0.28, -0.9); group.add(duct);
    const ductR = duct.clone(); ductR.position.x = 0.35; group.add(ductR);

    // 4. MASSIVE REAR WING
    const wingSupportL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.7, 0.5), mat);
    wingSupportL.position.set(-0.65, 0.45, 1.3); group.add(wingSupportL);
    const wingSupportR = wingSupportL.clone(); wingSupportR.position.x = 0.65; group.add(wingSupportR);
    const wingMain = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.7), mat);
    wingMain.position.set(0, 0.75, 1.3); group.add(wingMain);

    // 5. LIGHTS & PLATE
    const plate = createLicensePlate(); plate.rotation.y = Math.PI; plate.position.set(0, 0.25, 1.36); group.add(plate);

    addWheels(group, 0.72, 1.1);
    return group;
}

function create911() {
    const group = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: 0x03a9f4, metalness: 0.7, roughness: 0.05, clearcoat: 1.0 });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
    const lensMat = new THREE.MeshStandardMaterial({color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.5});
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x111111, metalness: 0.8, roughness: 0, transparent: true, opacity: 0.5, ior: 1.5 });

    // 1. BASE BODY & TEARDROP SILHOUETTE
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.4, 2.5), mat);
    base.position.y = 0.25; group.add(base);

    const cabin = new THREE.Mesh(new THREE.SphereGeometry(0.6, 24, 16), glassMat);
    cabin.scale.set(1.4, 0.9, 1.8); cabin.position.set(0, 0.7, 0.2); group.add(cabin);

    // Interior (Dashboard/Seats)
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.5, 0.3), blackMat);
    seat.position.set(-0.25, 0.55, 0.3); group.add(seat);
    const seatR = seat.clone(); seatR.position.x = 0.25; group.add(seatR);

    // 2. FROG EYE FENDERS
    const fGeo = new THREE.SphereGeometry(0.35, 16, 12);
    const fl = new THREE.Mesh(fGeo, mat); fl.scale.set(0.8, 1.1, 1.6); fl.position.set(-0.45, 0.35, -0.8); group.add(fl);
    const fr = fl.clone(); fr.position.x = 0.45; group.add(fr);

    // Headlight pods
    const lightPod = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 24), new THREE.MeshStandardMaterial({color:0xdddddd, metalness:1}));
    lightPod.rotation.x = -0.4; lightPod.position.set(-0.45, 0.65, -1.0); group.add(lightPod);
    const lpR = lightPod.clone(); lpR.position.x = 0.45; group.add(lpR);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), lensMat);
    lens.scale.set(1, 1, 0.4); lens.position.copy(lightPod.position).add(new THREE.Vector3(0, 0, -0.05)); group.add(lens);
    const lensR = lens.clone(); lensR.position.x = 0.45; group.add(lensR);

    // 3. WIDE REAR ARCHES
    const rl = new THREE.Mesh(fGeo, mat); rl.scale.set(1.0, 1.1, 1.5); rl.position.set(-0.48, 0.35, 0.9); group.add(rl);
    const rr = rl.clone(); rr.position.x = 0.48; group.add(rr);

    // 4. 964 BUMPERS
    const fb = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.3, 0.4), mat);
    fb.position.set(0, 0.25, -1.35); group.add(fb);
    const fFog = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.05), lensMat);
    fFog.position.set(-0.35, 0.25, -1.56); group.add(fFog);
    const fFogR = fFog.clone(); fFogR.position.x = 0.35; group.add(fFogR);

    // 5. PLATES & EMBLEMS
    const plateF = createLicensePlate(); plateF.position.set(0, 0.15, -1.56); group.add(plateF);
    const plateR = createLicensePlate(); plateR.rotation.y = Math.PI; plateR.position.set(0, 0.3, 1.41); group.add(plateR);
    const emblem = createEmblem(); emblem.position.set(0, 0.5, -1.1); emblem.rotation.x = -0.3; group.add(emblem);

    // Exhaust
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 12), new THREE.MeshStandardMaterial({color: 0x555555, metalness: 1}));
    exhaust.rotation.x = Math.PI/2; exhaust.position.set(0.4, 0.1, 1.35); group.add(exhaust);

    addWheels(group, 0.68, 0.85);
    return group;
}

function createF40() {
    const group = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xff0000, metalness: 0.8, roughness: 0.05, clearcoat: 1.0 });
    const meshMat = new THREE.MeshStandardMaterial({ color: 0x111111, wireframe: false });

    // Super Flat Complex Body
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.2, 3.2), mat);
    body.position.y = 0.15; group.add(body);

    const mid = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.35, 1.9), mat);
    mid.position.y = 0.3; group.add(mid);

    // NACA Ducts (Hood)
    const duct = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.02, 0.4), meshMat);
    duct.position.set(-0.35, 0.26, -0.8); group.add(duct);
    const ductR = duct.clone(); ductR.position.x = 0.35; group.add(ductR);

    // Pop-up Lights for F40
    const f40Pop = new THREE.Group();
    f40Pop.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.35), mat));
    const f40Lens = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.15), new THREE.MeshStandardMaterial({color:0xffffff, emissive:0xffffff}));
    f40Lens.position.set(0, 0.02, -0.18); f40Pop.add(f40Lens);
    f40Pop.rotation.x = -0.3;
    f40Pop.position.set(-0.35, 0.25, -1.1); group.add(f40Pop);
    const f40PopR = f40Pop.clone(); f40PopR.position.x = 0.35; group.add(f40PopR);

    // Side Vents
    const sideVent = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.2, 0.6), meshMat);
    sideVent.position.set(-0.71, 0.25, 0.5); group.add(sideVent);
    const sideVentR = sideVent.clone(); sideVentR.position.x = 0.71; group.add(sideVentR);

    // Massive Wing with Support
    const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.7, 0.6), mat);
    wingL.position.set(-0.65, 0.45, 1.3); group.add(wingL);
    const wingR = wingL.clone(); wingR.position.x = 0.65; group.add(wingR);
    const wingTop = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.7), mat);
    wingTop.position.set(0, 0.75, 1.3); group.add(wingTop);

    addWheels(group, 0.72, 1.1);
    return group;
}

function create356() {
    const group = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xeeeeee, metalness: 0.6, roughness: 0.1, clearcoat: 1.0 });
    const chrome = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1.0, roughness: 0.05 });
    const leather = new THREE.MeshStandardMaterial({ color: 0x442211 });

    // 1. SCULPTED "BATHTUB" BODY
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.35, 2.5), mat);
    base.position.y = 0.2; group.add(base);

    const curves = new THREE.Mesh(new THREE.SphereGeometry(0.65, 32, 24), mat);
    curves.scale.set(1.65, 0.65, 3.2); curves.position.y = 0.3; group.add(curves);

    // 2. SPEEDSTER WINDSHIELD (Low & Chrome framed)
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, metalness: 1, roughness: 0 });
    const winGroup = new THREE.Group();
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.1, 32, 1, true, 0, Math.PI), glassMat);
    glass.rotation.set(Math.PI/2, 0, Math.PI/2);
    winGroup.add(glass);
    const frame = new THREE.Mesh(new THREE.CylinderGeometry(0.61, 0.61, 0.02, 32, 1, true, 0, Math.PI), chrome);
    frame.rotation.set(Math.PI/2, 0, Math.PI/2);
    winGroup.add(frame);
    winGroup.position.set(0, 0.7, -0.2);
    group.add(winGroup);

    // 3. DETAILED INTERIOR
    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.2, 1.2), leather);
    cockpit.position.set(0, 0.55, 0.2); group.add(cockpit);

    // Gauges (Canvas)
    const gaugeTex = (() => {
        const c = document.createElement('canvas'); c.width = 128; c.height = 64; const x = c.getContext('2d');
        x.fillStyle = '#222'; x.fillRect(0,0,128,64);
        for(let i=0; i<3; i++) {
            x.beginPath(); x.arc(32 + i*32, 32, 12, 0, Math.PI*2); x.strokeStyle='#fff'; x.stroke();
            x.fillStyle='#fff'; x.font='8px Arial'; x.fillText('356', 25+i*32, 35);
        }
        return new THREE.CanvasTexture(c);
    })();
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.2), new THREE.MeshBasicMaterial({map: gaugeTex}));
    dash.position.set(-0.15, 0.7, -0.25); dash.rotation.x = -0.3; group.add(dash);

    const steering = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.015, 8, 16), chrome);
    steering.position.set(-0.25, 0.75, -0.2); steering.rotation.x = 1.2; group.add(steering);

    // 4. CHROME DETAILS & PLATES
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 1.2), chrome);
    trim.position.set(0, 0.58, -1.0); group.add(trim);
    
    const plate = createLicensePlate(); plate.rotation.y = Math.PI; plate.position.set(0, 0.35, 1.35); group.add(plate);

    // Beehive Tail Lights
    const tLight = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 12), new THREE.MeshStandardMaterial({color: 0xff0000, emissive: 0xff0000}));
    tLight.position.set(-0.35, 0.45, 1.25); group.add(tLight);
    const tLightR = tLight.clone(); tLightR.position.x = 0.35; group.add(tLightR);

    // Hubcaps (Special wheels for 356)
    add356Wheels(group, 0.62, 0.8, chrome);
    return group;
}

function add356Wheels(group, x, z, chromeMat) {
    const tireGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.2, 32);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x050505 });
    
    [{x: -x, z: -z}, {x: x, z: -z}, {x: -x, z: z}, {x: x, z: z}].forEach(p => {
        const wGroup = new THREE.Group();
        const tire = new THREE.Mesh(tireGeo, tireMat); tire.rotation.z = Math.PI/2; wGroup.add(tire);
        // Iconic Hubcap
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 16, 0, Math.PI*2, 0, Math.PI/2), chromeMat);
        cap.rotation.z = (p.x > 0 ? -1 : 1) * Math.PI/2;
        cap.position.x = (p.x > 0 ? 0.05 : -0.05);
        wGroup.add(cap);
        wGroup.position.set(p.x, 0, p.z); group.add(wGroup);
    });
}

function addWheels(group, x, z) {
    const tireGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.22, 32);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x020202, roughness: 1.0 });
    const rimMat = new THREE.MeshPhysicalMaterial({ color: 0xdddddd, metalness: 1.0, roughness: 0.1, clearcoat: 1.0 });
    const brakeMat = new THREE.MeshStandardMaterial({ color: 0xff0000 }); // Red Caliper

    [{x: -x, z: -z}, {x: x, z: -z}, {x: -x, z: z}, {x: x, z: z}].forEach(p => {
        const wheelGroup = new THREE.Group();
        
        // Tire
        const tire = new THREE.Mesh(tireGeo, tireMat);
        tire.rotation.z = Math.PI / 2;
        wheelGroup.add(tire);
        
        // Brake Disc
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.05, 16), new THREE.MeshStandardMaterial({color: 0x555555, metalness: 1}));
        disc.rotation.z = Math.PI / 2;
        disc.position.x = -0.05 * (p.x > 0 ? 1 : -1);
        wheelGroup.add(disc);

        // Caliper
        const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.08), brakeMat);
        caliper.position.set(-0.05 * (p.x > 0 ? 1 : -1), 0.1, 0);
        wheelGroup.add(caliper);

        // Rim & Spokes
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.1, 16), rimMat);
        hub.rotation.z = Math.PI / 2;
        hub.position.x = 0.06 * (p.x > 0 ? 1 : -1);
        wheelGroup.add(hub);

        for(let i=0; i<5; i++) {
            const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.45, 0.04), rimMat);
            spoke.rotation.x = (i/5) * Math.PI * 2;
            spoke.position.x = 0.06 * (p.x > 0 ? 1 : -1);
            wheelGroup.add(spoke);
        }

        wheelGroup.position.set(p.x, 0, p.z);
        group.add(wheelGroup);
    });

    // Contact Shadow
    const shadowGeo = new THREE.PlaneGeometry(x * 3, z * 2.8);
    const shadowMat = new THREE.MeshBasicMaterial({ 
        color: 0x000000, 
        transparent: true, 
        opacity: 0.4,
        map: generateShadowMap() 
    });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -0.08;
    group.add(shadow);
}

function generateShadowMap() {
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
}

function createPoliceCar() {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.3, roughness: 0.1 });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x050505, metalness: 0.8 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.5, 2.2), bodyMat);
    base.position.y = 0.25;
    group.add(base);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.4, 1.05), blackMat);
    cabin.position.set(0, 0.65, 0.1);
    group.add(cabin);

    const sirenBar = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.12, 0.25), new THREE.MeshStandardMaterial({ color: 0x111111 }));
    sirenBar.position.set(0, 0.85, 0.1);
    group.add(sirenBar);

    const blueLight = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.1, 0.2), new THREE.MeshBasicMaterial({ color: 0x0000ff }));
    blueLight.position.set(-0.25, 0.85, 0.1);
    group.add(blueLight);

    const redLight = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.1, 0.2), new THREE.MeshBasicMaterial({ color: 0xff0000 }));
    redLight.position.set(0.25, 0.85, 0.1);
    group.add(redLight);

    addWheels(group, 0.6, 0.75);
    return group;
}

function createCivilianCar() {
    const colors = [0x3366ff, 0x33cc33, 0xffcc00, 0x9933ff, 0xeeeeee, 0x333333];
    const color = colors[Math.floor(Math.random() * colors.length)];
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: color, metalness: 0.4, roughness: 0.2 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 1 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.48, 2.2), mat);
    body.position.set(0, 0.2, 0);
    group.add(body);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.4, 1.1), glassMat);
    cabin.position.set(0, 0.6, 0.1);
    group.add(cabin);

    addWheels(group, 0.6, 0.75);
    return group;
}

function spawnCivilian() {
    if (isPlaying && Math.random() < 0.012) { // Reduced from 0.02 for better balance
        const civ = createCivilianCar();
        // Spawn far in FRONT
        civ.position.set((Math.random() - 0.5) * 10, 0.3, playerCar.position.z - 400);
        civ.userData = { isCivilian: true };
        scene.add(civ);
        scenery.push(civ); // Using scenery array to manage civilians
    }
}

function startGame() {
    console.log("startGame() called");
    homeScreen.classList.add('hidden');
    preGameOverlay.classList.add('hidden');
    gameOverScreen.classList.add('hidden');
    
    // Play Intro Video first
    videoOverlay.classList.remove('hidden');
    introVideo.currentTime = 0;
    
    const playPromise = introVideo.play();
    if (playPromise !== undefined) {
        playPromise.then(() => {
            console.log("Intro video playing");
        }).catch(e => {
            console.warn("Video play blocked, starting game directly", e);
            onVideoEnd();
        });
    }

    introVideo.onended = onVideoEnd;
    
    // Auto-skip intro after 3.5 seconds to keep it snappy
    setTimeout(() => {
        if (!videoOverlay.classList.contains('hidden')) {
            console.log("Auto-skipping intro video");
            onVideoEnd();
        }
    }, 3500);
}

function onVideoEnd() {
    console.log("onVideoEnd() - Initializing gameplay");
    videoOverlay.classList.add('hidden');
    warningOverlay.classList.add('hidden');
    score = 0; speed = 0; playerX = 0; noAccelTimer = 0;
    
    // Reset player position explicitly
    updatePlayerCar();
    playerCar.position.set(0, 0.3, 0);
    
    policeCars.forEach(pc => scene.remove(pc)); policeCars = [];
    scenery.forEach(s => scene.remove(s)); scenery = [];
    
    // Create one persistent police car
    const pc = createPoliceCar();
    pc.position.set(0, 0.3, 100); 
    pc.userData = { vx: 0 };
    scene.add(pc);
    policeCars.push(pc);

    scoreElement.innerText = score;
    isPlaying = true;

    // Start audio
    initAudio();
    startEngineSound();

    animate();
}

function gameOver(reason) {
    isPlaying = false;
    stopAllSounds();
    const earned = Math.floor(score);
    totalCoins += earned;
    saveGameData();

    finalScoreElement.innerText = earned.toLocaleString();
    
    if (reason === 'police') {
        gameOverTitle.innerText = 'BUSTED!';
        gameOverTitle.style.color = '#ff0000';
        gameOverMsg.innerText = 'パトカーに追い詰められた...';
    } else {
        gameOverTitle.innerText = 'CRASHED!';
        gameOverTitle.style.color = '#ffcc00';
        gameOverMsg.innerText = '一般車に衝突してしまった！';
    }
    
    gameOverScreen.classList.remove('hidden');
}



function animate() {
    if (!isPlaying) return;
    requestAnimationFrame(animate);
    frameCount++;
    const delta = clock.getDelta();

    if (keys.ArrowUp || keys.KeyW) {
        speed += acceleration;
        noAccelTimer = 0;
        warningOverlay.classList.add('hidden');
    }
    else {
        if (keys.ArrowDown || keys.KeyS) speed -= acceleration * 2;
        else speed *= friction;
        
        // Increase timer if not accelerating
        noAccelTimer++;
        if (noAccelTimer > 100) { // Show warning after ~1.5s
            warningOverlay.classList.remove('hidden');
        }
        if (noAccelTimer > 200) { // Busted after ~3.3s
            gameOver('police');
            return;
        }
    }
    
    // Automatic cruising: speed won't fall below minSpeed
    speed = Math.max(minSpeed, Math.min(speed, maxSpeed));

    // Constant turning speed for arcade feel (Even slower)
    const currentTurnSpeed = 0.06;
    if (keys.ArrowLeft || keys.KeyA) playerX -= currentTurnSpeed;
    if (keys.ArrowRight || keys.KeyD) playerX += currentTurnSpeed;
    playerX = Math.max(-5, Math.min(5, playerX));

        playerCar.position.x = playerX;
    playerCar.position.z -= speed;
    playerCar.rotation.y = -playerX * 0.03;
    playerCar.rotation.z = -playerX * 0.01;

    camera.position.x = playerX * 0.3;
    camera.position.y = 1.6 + (speed * 0.1);
    camera.position.z = playerCar.position.z + 5;
    camera.lookAt(playerX, 1, playerCar.position.z - 20);

    // Fixed Background: Keep skydome centered on camera
    if (typeof skydome !== 'undefined') {
        skydome.position.copy(camera.position);
    }

    // Single Police Tracking Logic
    if (policeCars.length > 0) {
        const pc = policeCars[0];
        
        // Follow player's X aggressively (Faster response)
        const targetX = playerX;
        const dx = targetX - pc.position.x;
        pc.userData.vx += dx * 0.04; // Increased from 0.01 for more aggressive tracking
        pc.userData.vx *= 0.85; // Slightly less friction for faster snaps
        pc.position.x += pc.userData.vx;

        // Maintain distance from behind, close in VERY aggressively
        const idealDist = 2.5; // Almost touching the bumper
        const targetZ = playerCar.position.z + idealDist;
        pc.position.z += (targetZ - pc.position.z) * 0.15; // Close in much faster

        // Siren
        if (frameCount % 10 === 0) {
            const siren = pc.getObjectByName("siren");
            const light = pc.getObjectByName("sirenLight");
            const flash = (frameCount / 10) % 2 === 0;
            siren.material.color.setHex(flash ? 0xff0000 : 0x0000ff);
            light.color.setHex(flash ? 0xff0000 : 0x0000ff);
        }

        // Collision Check (Smaller hitbox: 2.0 -> 1.5)
        if (pc.position.distanceTo(playerCar.position) < 1.5) {
            gameOver('police');
        }
    }

    // Civilian Logic (Obstacles from front)
    for (let i = scenery.length - 1; i >= 0; i--) {
        const civ = scenery[i];
        if (civ.userData.isCivilian) {
            // Civilians move slowly towards the player (simulating they are driving slower)
            civ.position.z += 0.2; 
            
            // Collision Check (Smaller hitbox: 1.8 -> 1.3)
            if (civ.position.distanceTo(playerCar.position) < 1.3) {
                gameOver('civilian');
            }

            // Remove if far behind
            if (civ.position.z > playerCar.position.z + 50) {
                scene.remove(civ);
                scenery.splice(i, 1);
            }
        }
    }

    spawnCivilian();
    score += speed * 25;
    scoreElement.innerText = Math.floor(score);

    // Update sounds
    updateEngineSound(speed, maxSpeed);
    if (policeCars.length > 0) {
        updateSirenSound(policeCars[0].position.distanceTo(playerCar.position));
    }

    renderer.render(scene, camera);
    
    // Render Rear View
    rearCamera.position.x = playerCar.position.x;
    rearCamera.position.z = playerCar.position.z;
    rearRenderer.render(scene, rearCamera);
}

// Responsive resizing
window.addEventListener('resize', () => {
    if (!renderer) return;
    const width = gameContainer.clientWidth;
    const height = width * (9/16);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
});

init();
// Initial render to show background
if (renderer) renderer.render(scene, camera);
