/**
 * 数字孪生 —— 3D 场景
 * ============================================================================
 * 复用 threejs 的 useThreeScene 基建（renderer / camera / controls / resize / dispose），
 * 复用 three-iot-scene 的程序化设备几何与数据点定义，只补这里特有的事：
 *   1. 拾取：Raycaster 点选设备 → 回调给页面，驱动右侧图表联动；
 *   2. 选中反馈：设备脚下的脉冲光环 + 相机目标点平滑靠拢；
 *   3. 状态着色：按 TWIN_STATUS_COLOR 与图表同源，避免两套配色；
 *   4. 大屏质感：指数雾 + 地面扫描环 + 漂浮粒子 + 设备光晕 + 名牌标签。
 *
 * 说明：所有升级内容都在 onInit/onFrame 回调里挂到 scene，不侵入 useThreeScene 的
 * 渲染循环。发光用 emissive + 半透明 Sprite 近似辉光，避免 EffectComposer 后期管线
 * 与 three-compat 的线性色彩管线冲突。装饰物挂在 scene 而非 world，避免影响拾取。
 */
import type { Ref } from 'vue';
import * as THREE from 'three';
import { useThreeScene, type ThreeSceneContext } from '@/pages/threejs/shared/useThreeScene';
import { buildDevice, DEVICE_POSITIONS, type DeviceInstance } from '@/components/three-iot-scene/src/devices';
import { TWIN_DEVICES, TWIN_STATUS_COLOR, deviceById, tagsOfDevice, type TwinStatus } from './twin-data';

export interface TwinSceneOptions {
  /** 点选设备（也用于图表反选时同步高亮，由页面调用 focus） */
  onSelect: (id: string) => void;
}

const DEFAULT_TARGET = new THREE.Vector3(0, 1.1, 0);
const DEFAULT_CAMERA = new THREE.Vector3(13, 10, 15);
/** 判定为「点击」而非「拖拽」的位移阈值（px） */
const CLICK_TOLERANCE = 6;
const FOG_COLOR = 0x070b14;

/** 不同状态下数据点相对正常值的放大系数，让异常设备在 3D 里明显偏离常态 */
const STATUS_VALUE_FACTOR: Record<TwinStatus, number> = {
  normal: 1,
  warn: 1.03,
  alarm: 1.1,
};

/** 生成径向渐变光晕纹理（白色，配色交给 SpriteMaterial.color） */
const makeGlowTexture = (): THREE.CanvasTexture => {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.28, 'rgba(255,255,255,0.5)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(canvas);
};

/** 生成设备名牌纹理（状态色左边条 + 名称） */
const makeLabelTexture = (name: string, color: string): THREE.CanvasTexture => {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(10,16,30,0.82)';
    ctx.fillRect(0, 12, 320, 56);
    ctx.fillStyle = color;
    ctx.fillRect(0, 12, 6, 56);
    ctx.strokeStyle = 'rgba(124,160,255,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 12, 320, 56);
    ctx.font = 'bold 30px sans-serif';
    ctx.fillStyle = '#eaf1ff';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 20, 41);
  }
  return new THREE.CanvasTexture(canvas);
};

export const useTwinScene = (containerRef: Ref<HTMLElement | null>, options: TwinSceneOptions) => {
  const instances = new Map<string, DeviceInstance>();
  const rings = new Map<string, THREE.Mesh>();
  const anchors = new Map<string, THREE.Vector3>();
  const values = new Map<string, Record<string, number>>();
  const halos = new Map<string, THREE.Sprite>();
  const labels = new Map<string, THREE.Sprite>();
  const createdTextures: THREE.Texture[] = [];
  const focusPoint = DEFAULT_TARGET.clone();
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let world: THREE.Group | null = null;
  let scanRings: THREE.Mesh[] = [];
  let particles: THREE.Points | null = null;
  let particlePositions: Float32Array | null = null;
  let unbindPick: (() => void) | null = null;
  let selectedId = TWIN_DEVICES[0].id;

  /** 在每台设备上方挂名牌 + 脚下挂光晕 */
  const buildDecorations = (scene: THREE.Scene, deviceId: string, color: string, height: number) => {
    const glowTex = makeGlowTexture();
    createdTextures.push(glowTex);
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: new THREE.Color(color),
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const anchor = anchors.get(deviceId);
    if (anchor) {
      halo.position.set(anchor.x, 0.12, anchor.z);
      halo.scale.set(4.2, 4.2, 1);
    }
    scene.add(halo);
    halos.set(deviceId, halo);

    const labelTex = makeLabelTexture(deviceById(deviceId).name, color);
    createdTextures.push(labelTex);
    const label = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthWrite: false, opacity: 0.9 }),
    );
    if (anchor) {
      label.position.set(anchor.x, height, anchor.z);
      label.scale.set(3.2, 0.8, 1);
    }
    scene.add(label);
    labels.set(deviceId, label);
  };

  /** 地面扫描环：三圈从中心扩散的涟漪 */
  const buildScanRings = (scene: THREE.Scene) => {
    scanRings = Array.from({ length: 3 }, (_, i) => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.96, 1, 96),
        new THREE.MeshBasicMaterial({
          color: 0x4a8fff,
          transparent: true,
          opacity: 0.18,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.02 + i * 0.001;
      ring.userData.phase = i / 3;
      scene.add(ring);
      return ring;
    });
  };

  /** 漂浮粒子：缓慢上升的蓝色微光点 */
  const buildParticles = (scene: THREE.Scene) => {
    const count = 220;
    particlePositions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      particlePositions[i * 3] = (Math.random() - 0.5) * 46;
      particlePositions[i * 3 + 1] = Math.random() * 14;
      particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 32;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    particles = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color: 0x7fb2ff,
        size: 0.07,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    scene.add(particles);
  };

  const buildWorld = (scene: THREE.Scene) => {
    scene.fog = new THREE.FogExp2(FOG_COLOR, 0.016);

    scene.add(new THREE.AmbientLight(0x8fa4c8, 1.0));

    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(12, 18, 10);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 60;
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x7c5cff, 1.5);
    rim.position.set(-14, 8, -10);
    scene.add(rim);

    const fill = new THREE.PointLight(0x2f7fe0, 1.2, 40);
    fill.position.set(0, 6, 0);
    scene.add(fill);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(64, 64),
      new THREE.MeshStandardMaterial({ color: 0x0a1020, roughness: 0.86, metalness: 0.16 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(64, 64, 0x2a3a5c, 0x14203a);
    grid.position.y = 0.005;
    scene.add(grid);

    world = new THREE.Group();
    TWIN_DEVICES.forEach((device) => {
      const instance = buildDevice(device.kind);
      const [x, y, z] = DEVICE_POSITIONS[device.kind];
      instance.group.position.set(x, y, z);
      instance.group.userData.deviceId = device.id;
      world?.add(instance.group);
      instances.set(device.id, instance);
      anchors.set(device.id, new THREE.Vector3(x, y + 1.1, z));
      values.set(device.id, {});

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.62, 1.9, 64),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(TWIN_STATUS_COLOR[device.status]),
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.03, z);
      ring.visible = device.status !== 'normal';
      if (ring.visible) (ring.material as THREE.MeshBasicMaterial).opacity = 0.45;
      world?.add(ring);
      rings.set(device.id, ring);

      buildDecorations(scene, device.id, TWIN_STATUS_COLOR[device.status], y + instance.labelOffset.y + 0.6);
    });
    scene.add(world);

    buildScanRings(scene);
    buildParticles(scene);
  };

  /** 绑定拾取：拖动旋转不应触发选中，用 pointerdown/pointerup 的位移阈值判断 */
  const bindPicking = (context: ThreeSceneContext) => {
    const canvas = context.renderer.domElement;
    let downAt: { x: number; y: number } | null = null;

    const pickAt = (event: PointerEvent) => {
      if (!world) return;
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, context.camera);
      const hits = raycaster.intersectObjects(world.children, true);
      if (!hits.length) return;
      let node: THREE.Object3D | null = hits[0].object;
      while (node && !node.userData.deviceId) {
        node = node.parent;
      }
      const id = node?.userData.deviceId as string | undefined;
      if (id) options.onSelect(id);
    };

    const onPointerDown = (event: PointerEvent) => {
      downAt = { x: event.clientX, y: event.clientY };
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!downAt) return;
      const moved = Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y);
      downAt = null;
      if (moved <= CLICK_TOLERANCE) pickAt(event);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
    };
  };

  const { ctx } = useThreeScene({
    containerRef,
    background: FOG_COLOR,
    shadowMap: true,
    camera: { fov: 45, position: [DEFAULT_CAMERA.x, DEFAULT_CAMERA.y, DEFAULT_CAMERA.z], lookAt: [0, 1.1, 0] },
    controls: {
      autoRotate: true,
      autoRotateSpeed: 0.45,
      minDistance: 7,
      maxDistance: 42,
      target: [DEFAULT_TARGET.x, DEFAULT_TARGET.y, DEFAULT_TARGET.z],
    },
    onInit: (context) => {
      buildWorld(context.scene);
      unbindPick = bindPicking(context);
    },
    onFrame: (context, delta, elapsed) => {
      TWIN_DEVICES.forEach((device, index) => {
        const instance = instances.get(device.id);
        const record = values.get(device.id);
        if (!instance || !record) return;
        const base = STATUS_VALUE_FACTOR[device.status];
        tagsOfDevice(device.id).forEach((tag, tagIndex) => {
          const wave = Math.sin(elapsed * 1.5 + index + tagIndex) * 0.02;
          record[tag.key] = tag.normal * base * (1 + wave);
        });
        instance.update(record, delta, device.status === 'alarm', elapsed);
      });

      // 状态环：选中设备脉冲高亮，非正常设备常亮微光，正常且未选中的隐藏
      rings.forEach((ring, id) => {
        const material = ring.material as THREE.MeshBasicMaterial;
        if (id === selectedId) {
          ring.visible = true;
          ring.scale.setScalar(1 + Math.sin(elapsed * 3.4) * 0.06);
          material.opacity = 0.65 + Math.sin(elapsed * 3.4) * 0.25;
          return;
        }
        ring.visible = deviceById(id).status !== 'normal';
        ring.scale.setScalar(1);
        material.opacity = 0.4;
      });

      // 设备光晕 / 名牌：选中项更亮、略微抬升
      halos.forEach((halo, id) => {
        const material = halo.material as THREE.SpriteMaterial;
        const isActive = id === selectedId;
        material.opacity = isActive ? 0.85 : 0.34 + Math.sin(elapsed * 1.8 + id.length) * 0.08;
        const base = isActive ? 5.4 : 4.0;
        const s = base + Math.sin(elapsed * 2.6 + id.length) * (isActive ? 0.35 : 0.15);
        halo.scale.set(s, s, 1);
      });
      labels.forEach((label, id) => {
        (label.material as THREE.SpriteMaterial).opacity = id === selectedId ? 1 : 0.62;
      });

      // 扫描环：三圈错相扩散，半径越大越淡
      scanRings.forEach((ring) => {
        const phase = (elapsed * 0.16 + (ring.userData.phase as number)) % 1;
        const scale = 1 + phase * 15;
        ring.scale.setScalar(scale);
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.28 * (1 - phase);
      });

      // 粒子缓慢上升，越过顶部回到底部
      if (particles && particlePositions) {
        for (let i = 0; i < particlePositions.length; i += 3) {
          particlePositions[i + 1] += delta * 0.35;
          if (particlePositions[i + 1] > 14) particlePositions[i + 1] = 0;
        }
        (particles.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        particles.rotation.y = elapsed * 0.01;
      }

      // 相机目标平滑靠拢选中设备
      context.controls.target.lerp(focusPoint, 0.08);
    },
    onDispose: () => {
      unbindPick?.();
      unbindPick = null;
      createdTextures.forEach((texture) => texture.dispose());
      createdTextures.length = 0;
    },
  });

  /** 高亮并聚焦某台设备（图表点击 / 设备列表点击都会走这里） */
  const focus = (id: string) => {
    selectedId = id;
    const anchor = anchors.get(id);
    if (anchor) focusPoint.copy(anchor);
    if (ctx.controls) ctx.controls.autoRotate = false;
    // 状态色写进光环与光晕，切换设备时颜色跟着状态走
    const color = new THREE.Color(TWIN_STATUS_COLOR[deviceById(id).status]);
    const ring = rings.get(id);
    if (ring) (ring.material as THREE.MeshBasicMaterial).color = color;
    const halo = halos.get(id);
    if (halo) (halo.material as THREE.SpriteMaterial).color = color;
  };

  /** 回到默认视角 */
  const resetView = () => {
    focusPoint.copy(DEFAULT_TARGET);
    if (!ctx.camera || !ctx.controls) return;
    ctx.camera.position.copy(DEFAULT_CAMERA);
    ctx.controls.target.copy(DEFAULT_TARGET);
    ctx.controls.autoRotate = true;
  };

  return { focus, resetView };
};
