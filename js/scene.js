/**
 * Three.js 场景搭建：渲染器、相机、灯光、环境贴图、Bloom 后期、鼠标轨道控制与主题联动。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { CONFIG, STATE, getActiveTheme } from './config.js';
import { damp } from './utils.js';

export let scene;
export let camera;
export let renderer;
export let composer;
export let controls;
export let mainGroup;

let innerLight;
let spotMain;
let spotBack;
let auroraUniforms = null;
let recentering = false;

const _offset = new THREE.Vector3();
const _spherical = new THREE.Spherical();
const _defaultTarget = new THREE.Vector3(0, 2, 0);

export const clock = new THREE.Clock();

export function calcCameraZ() {
    const aspect = window.innerWidth / window.innerHeight;
    return aspect < 1 ? Math.min(82, CONFIG.camera.z / Math.max(aspect * 1.25, 0.6)) : CONFIG.camera.z;
}

/** 触发相机沿球面弧线平滑拉回正前方最佳观赏视角 */
export function triggerCameraRecenter() {
    recentering = true;
}

export function updateCameraRecenter(dt) {
    if (!recentering || !controls || !camera || STATE.userControllingCamera) return;

    const k = damp(4.5, dt);
    controls.target.lerp(_defaultTarget, k);

    _offset.copy(camera.position).sub(controls.target);
    _spherical.setFromVector3(_offset);

    const targetRadius = calcCameraZ();
    const targetPhi = Math.PI / 2; // 水平平视
    const targetTheta = 0;         // 正前方 +Z

    _spherical.radius = THREE.MathUtils.lerp(_spherical.radius, targetRadius, k);
    _spherical.phi = THREE.MathUtils.lerp(_spherical.phi, targetPhi, k);
    _spherical.theta = THREE.MathUtils.lerp(_spherical.theta, targetTheta, k);
    _spherical.makeSafe();

    _offset.setFromSpherical(_spherical);
    camera.position.copy(controls.target).add(_offset);

    if (
        Math.abs(_spherical.radius - targetRadius) < 0.15 &&
        Math.abs(_spherical.phi - targetPhi) < 0.01 &&
        Math.abs(_spherical.theta - targetTheta) < 0.01
    ) {
        recentering = false;
    }
}

export function getEffectivePixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    const minPR = CONFIG.activeQuality === 'high' ? 1.5 : 1;
    return Math.min(Math.max(dpr, minPR), CONFIG.render.pixelRatio || 2);
}

export function getMaxAnisotropy() {
    return renderer ? Math.min(renderer.capabilities.getMaxAnisotropy(), 16) : 4;
}

export function initScene() {
    const container = document.getElementById('canvas-container');
    const theme = getActiveTheme();
    const pr = getEffectivePixelRatio();

    scene = new THREE.Scene();
    scene.background = new THREE.Color(theme.bg);
    scene.fog = new THREE.FogExp2(theme.fog, 0.0055);

    camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 2, calcCameraZ());

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(pr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    container.appendChild(renderer.domElement);

    mainGroup = new THREE.Group();
    scene.add(mainGroup);

    setupEnvironment();
    setupLights(theme);
    setupAurora(theme);
    setupStarfield();
    setupControls();
    setupPostProcessing();

    window.addEventListener('resize', onResize);
}

const AURORA_COLORS = {
    ice:  [0x33e0ff, 0x9b6dff],
    gold: [0xffcf70, 0x9c66cc],
    rose: [0xff88b8, 0xb57aff],
};

export function updateSceneTheme(theme) {
    if (!scene) return;
    scene.background.setHex(theme.bg);
    scene.fog.color.setHex(theme.fog);
    if (innerLight) innerLight.color.setHex(theme.innerLight);
    if (spotMain) spotMain.color.setHex(theme.spotMain);
    if (spotBack) spotBack.color.setHex(theme.spotBack);
    if (auroraUniforms) {
        const pair = AURORA_COLORS[theme.key] || AURORA_COLORS.ice;
        auroraUniforms.uColA.value.setHex(pair[0]);
        auroraUniforms.uColB.value.setHex(pair[1]);
    }
}

export function updateAurora() {
    if (auroraUniforms) {
        auroraUniforms.uTime.value = clock.elapsedTime;
    }
}

function setupAurora(theme) {
    const pair = AURORA_COLORS[theme.key] || AURORA_COLORS.ice;
    auroraUniforms = {
        uTime: { value: 0 },
        uColA: { value: new THREE.Color(pair[0]) },
        uColB: { value: new THREE.Color(pair[1]) },
    };

    const mat = new THREE.ShaderMaterial({
        uniforms: auroraUniforms,
        vertexShader: /* glsl */ `
            uniform float uTime;
            varying vec2 vUv;
            void main() {
                vUv = uv;
                vec3 pos = position;
                pos.z += sin(uv.x * 7.0 + uTime * 0.35) * 4.5 + cos(uv.y * 4.0 + uTime * 0.25) * 2.0;
                pos.y += sin(uv.x * 5.0 - uTime * 0.22) * 1.8;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            uniform vec3 uColA;
            uniform vec3 uColB;
            varying vec2 vUv;
            void main() {
                float curtain = sin(vUv.x * 11.0 + uTime * 0.28 + sin(vUv.x * 3.2 - uTime * 0.14) * 1.5) * 0.5 + 0.5;
                float curtain2 = sin(vUv.x * 19.0 - uTime * 0.34 + vUv.y * 3.0) * 0.5 + 0.5;
                float band = pow(curtain * 0.65 + curtain2 * 0.35, 1.7);

                // 水平与垂直柔和渐隐，绝无边缘硬切
                float edgeX = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
                float edgeY = smoothstep(0.0, 0.38, vUv.y) * smoothstep(1.0, 0.52, vUv.y);
                float alpha = clamp(band * edgeX * edgeY * 0.22, 0.0, 0.22);

                vec3 col = mix(uColA, uColB, smoothstep(0.25, 0.85, vUv.y + sin(vUv.x * 4.0 + uTime * 0.18) * 0.15));
                gl_FragColor = vec4(col * alpha, alpha);
            }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
    });

    const aurora = new THREE.Mesh(new THREE.PlaneGeometry(180, 48, 48, 12), mat);
    aurora.position.set(0, 16, -68);
    aurora.rotation.x = 0.08;
    aurora.frustumCulled = false;
    scene.add(aurora);
}

function setupEnvironment() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
}

function setupLights(theme) {
    scene.add(new THREE.AmbientLight(0xffffff, 0.6));

    innerLight = new THREE.PointLight(theme.innerLight, 2, 22);
    innerLight.position.set(0, 5, 0);
    mainGroup.add(innerLight);

    spotMain = new THREE.SpotLight(theme.spotMain, 1200);
    spotMain.position.set(30, 40, 40);
    spotMain.angle = 0.5;
    spotMain.penumbra = 0.5;
    scene.add(spotMain);

    spotBack = new THREE.SpotLight(theme.spotBack, 850);
    spotBack.position.set(-30, 20, -30);
    scene.add(spotBack);

    const fill = new THREE.DirectionalLight(0xffeebb, 0.8);
    fill.position.set(0, 0, 50);
    scene.add(fill);
}

function setupStarfield() {
    // 远景星空：细小蓝白星点，撑满夜空层次
    const count = 900;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const c = new THREE.Color();

    for (let i = 0; i < count; i++) {
        const r = 70 + Math.random() * 90;
        const th = Math.random() * Math.PI * 2;
        const ph = Math.acos(2 * Math.random() - 1);
        positions[i * 3] = r * Math.sin(ph) * Math.cos(th);
        positions[i * 3 + 1] = r * Math.cos(ph) * 0.8 + 8;
        positions[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
        c.setHSL(0.58 + Math.random() * 0.06, 0.45, 0.5 + Math.random() * 0.4);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const stars = new THREE.Points(
        geo,
        new THREE.PointsMaterial({
            size: 0.9,
            vertexColors: true,
            transparent: true,
            opacity: 0.85,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        })
    );
    stars.frustumCulled = false;
    scene.add(stars);
}

function setupControls() {
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = CONFIG.camera.minDistance;
    controls.maxDistance = CONFIG.camera.maxDistance;
    controls.target.set(0, 2, 0);

    controls.addEventListener('start', () => {
        STATE.userControllingCamera = true;
        recentering = false;
    });
    controls.addEventListener('end', () => { STATE.userControllingCamera = false; });

    controls.update();
}

function setupPostProcessing() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = getEffectivePixelRatio();

    // 显式开启 WebGL2 4x MSAA 多重采样抗锯齿 + HalfFloat HDR 离屏缓冲
    const msaaSamples = renderer.capabilities.isWebGL2 ? 4 : 0;
    const renderTarget = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        samples: msaaSamples,
    });

    const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(w * pr, h * pr),
        0.38,
        0.28,
        0.94
    );

    const outputPass = new OutputPass();

    composer = new EffectComposer(renderer, renderTarget);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloomPass);
    composer.addPass(outputPass);
}

function onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = getEffectivePixelRatio();

    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
}
