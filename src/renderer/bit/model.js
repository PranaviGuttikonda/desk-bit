import * as THREE from '../../../node_modules/three/build/three.module.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * Rounded box geometry.
 *
 * Given: a box size and a corner radius.
 * Approach: start from a finely divided box and push every vertex onto the
 * surface of a smaller inner box grown by the radius, setting each normal
 * from the same direction so the curved edges shade smoothly.
 */
export function roundedBox(w, h, d, r, seg = 10) {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const v = new THREE.Vector3();
  const core = new THREE.Vector3();
  const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    core.set(clamp(v.x, -hx, hx), clamp(v.y, -hy, hy), clamp(v.z, -hz, hz));
    v.sub(core).normalize();
    nor.setXYZ(i, v.x, v.y, v.z);
    v.multiplyScalar(r).add(core);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

function roundedRect(w, h, r, target = new THREE.Shape()) {
  const x = -w / 2, y = -h / 2;
  target.moveTo(x + r, y);
  target.lineTo(x + w - r, y);
  target.quadraticCurveTo(x + w, y, x + w, y + r);
  target.lineTo(x + w, y + h - r);
  target.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  target.lineTo(x + r, y + h);
  target.quadraticCurveTo(x, y + h, x, y + h - r);
  target.lineTo(x, y + r);
  target.quadraticCurveTo(x, y, x + r, y);
  return target;
}

/**
 * Soft round shadow under Bit's feet.
 *
 * Given: nothing.
 * Approach: a flat plane with a radial gradient texture instead of real
 * shadow mapping, so the transparent window shows no hard shadow edges.
 */
function contactShadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.35)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 1.7),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
  );
  plane.rotation.x = -Math.PI / 2;
  plane.scale.y = 0.6;
  plane.position.y = 0.005;
  return plane;
}

const matte = (hex, roughness = 0.62) => new THREE.MeshStandardMaterial({ color: hex, roughness, metalness: 0 });

/**
 * Builds Bit and its studio lights.
 *
 * Given: nothing.
 * Approach: a group hierarchy that matches how Bit moves. `squash` scales from
 * the feet for hops, `lift` raises the body, shoulders pivot the arms and the
 * neck carries the head, ear pods, headphones and the face screen. The face is
 * a canvas texture so expressions and icons are drawn in 2D.
 *
 * Returns the scene, camera and every part the animator moves.
 */
export function createBit() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x7d8590, 2.8));
  const key = new THREE.DirectionalLight(0xffffff, 4.7);
  key.position.set(3, 6, 4);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 1.4);
  fill.position.set(-4, 2, -1);
  scene.add(fill);

  const shadow = contactShadow();
  scene.add(shadow);

  const mat = {
    body: matte('#5E656E'),
    rim: matte('#2C3035', 0.5),
    ear: matte('#474D55'),
    shell: matte('#1D1E21', 0.72),
    pad: matte('#121315', 0.9),
    chrome: new THREE.MeshStandardMaterial({ color: '#C9CED6', metalness: 0.55, roughness: 0.26 }),
  };
  const add = (parent, geo, m, x, y, z) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  const bot = new THREE.Group();
  bot.rotation.y = 0.35;
  scene.add(bot);
  const squash = new THREE.Group();
  bot.add(squash);
  const lift = new THREE.Group();
  squash.add(lift);

  add(lift, roundedBox(0.28, 0.36, 0.32, 0.13), mat.body, -0.19, 0.18, 0);
  add(lift, roundedBox(0.28, 0.36, 0.32, 0.13), mat.body, 0.19, 0.18, 0);

  const torso = new THREE.Group();
  torso.position.y = 0.62;
  lift.add(torso);
  add(torso, roundedBox(0.96, 0.66, 0.76, 0.26), mat.body, 0, 0, 0);

  const shoulderL = new THREE.Group();
  shoulderL.position.set(-0.5, 0.15, 0);
  shoulderL.rotation.z = -0.28;
  torso.add(shoulderL);
  add(shoulderL, roundedBox(0.2, 0.38, 0.24, 0.1), mat.body, -0.06, -0.17, 0);
  const shoulderR = new THREE.Group();
  shoulderR.position.set(0.5, 0.15, 0);
  shoulderR.rotation.z = 0.28;
  torso.add(shoulderR);
  add(shoulderR, roundedBox(0.2, 0.38, 0.24, 0.1), mat.body, 0.06, -0.17, 0);

  const HW = 1.62, HH = 1.2, HD = 1.3;
  const neck = new THREE.Group();
  neck.position.y = 0.92;
  lift.add(neck);
  const head = new THREE.Group();
  head.position.y = HH / 2 - 0.04;
  neck.add(head);
  add(head, roundedBox(HW, HH, HD, 0.3), mat.body, 0, 0, 0);
  const earL = add(head, roundedBox(0.16, 0.46, 0.42, 0.07), mat.ear, -HW / 2 - 0.05, -0.02, -0.06);
  const earR = add(head, roundedBox(0.16, 0.46, 0.42, 0.07), mat.ear, HW / 2 + 0.05, -0.02, -0.06);

  // Headphones: a padded band that hugs the head, chrome sliders and oval cups.
  const headphones = new THREE.Group();
  head.add(headphones);
  const bandPath = [new THREE.Vector3(0.95, 0.3, 0), new THREE.Vector3(0.95, 0.33, 0)];
  for (let i = 1; i < 40; i++) {
    const a = (i / 40) * Math.PI;
    bandPath.push(new THREE.Vector3(0.95 * Math.cos(a), 0.33 + 0.36 * Math.sin(a), 0));
  }
  bandPath.push(new THREE.Vector3(-0.95, 0.33, 0), new THREE.Vector3(-0.95, 0.3, 0));
  const band = add(headphones, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bandPath), 120, 0.05, 14), mat.shell, 0, 0, -0.06);
  band.scale.z = 2.4;
  const cups = [-1, 1].map((sx) => {
    const side = new THREE.Group();
    side.position.set(sx * (HW / 2 + 0.1), -0.08, -0.06);
    headphones.add(side);
    add(side, roundedBox(0.055, 0.28, 0.09, 0.025), mat.chrome, sx * 0.04, 0.27, 0);
    add(side, roundedBox(0.2, 0.56, 0.46, 0.09), mat.shell, sx * 0.04, -0.02, 0);
    add(side, roundedBox(0.1, 0.5, 0.4, 0.05), mat.pad, -sx * 0.07, -0.02, 0);
    return side;
  });

  // Face: a raised rim around a recessed screen.
  const SW = 0.92, SH = 0.6;
  const ring = roundedRect(SW + 0.16, SH + 0.16, 0.2);
  ring.holes.push(roundedRect(SW, SH, 0.15, new THREE.Path()));
  add(head, new THREE.ExtrudeGeometry(ring, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 4, curveSegments: 28 }), mat.rim, 0, 0.02, HD / 2 - 0.03);

  const screenGeo = new THREE.ShapeGeometry(roundedRect(SW, SH, 0.15), 28);
  const uv = screenGeo.attributes.uv;
  const p = screenGeo.attributes.position;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + SW / 2) / SW, (p.getY(i) + SH / 2) / SH);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 334;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const screen = new THREE.Mesh(screenGeo, new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  screen.position.set(0, 0.02, HD / 2 + 0.004);
  head.add(screen);

  return {
    scene, camera, bot, squash, lift, torso, neck, head,
    shoulderL, shoulderR, earL, earR, headphones, cups,
    face: { canvas, texture }, shadow,
  };
}

