/*
 * Ridge Runner - the car.
 *
 * A smooth sports coupe built by lofting rounded superellipse cross sections
 * along the body (lower shell and glass cabin), with partial lofts for the
 * painted roof, then layered details: torus wheel arches, lathe-profiled
 * tyres, multi-spoke rims with brake discs and calipers, painted pillars,
 * swept headlight lenses, tail light bar, carbon aero parts and a spot light
 * for the headlight beam. Also builds the fallback environment cubemap.
 * Uses the global THREE.
 */
(function (root) {
  "use strict";
  var AR = (root.AR = root.AR || {});
  var T = root.THREE;
  var clamp = AR.clamp;

  /** Six-face gradient cubemap: blue sky above, warm horizon, dark ground. */
  AR.makeEnvCube = function () {
    function face(top, mid, bot, sun) {
      var c = root.document.createElement("canvas");
      c.width = 64; c.height = 64;
      var g = c.getContext("2d");
      var gr = g.createLinearGradient(0, 0, 0, 64);
      gr.addColorStop(0, top); gr.addColorStop(0.5, mid); gr.addColorStop(1, bot);
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      if (sun) {
        var rg = g.createRadialGradient(40, 26, 0, 40, 26, 26);
        rg.addColorStop(0, "rgba(255,240,205,0.95)");
        rg.addColorStop(1, "rgba(255,200,120,0)");
        g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
      }
      return c;
    }
    var sky = face("#2a62b8", "#f4c793", "#e8b27e", true);
    var side = face("#2f6cc4", "#ffd9ae", "#5a4a3a", false);
    var ground = face("#3b3b32", "#2e2d26", "#1d1c17", false);
    var tex = new T.CubeTexture([side, side, sky, ground, side, side]);
    tex.colorSpace = T.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  function plateTexture() {
    var c = root.document.createElement("canvas");
    c.width = 256; c.height = 64;
    var g = c.getContext("2d");
    g.fillStyle = "#f1f1ee"; g.fillRect(0, 0, 256, 64);
    g.strokeStyle = "#161616"; g.lineWidth = 6; g.strokeRect(3, 3, 250, 58);
    g.fillStyle = "#101418"; g.font = "800 42px Arial, sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("RR 2026", 128, 35);
    var t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }

  /** Door roundel: a white disc with a ring and the race number 00. */
  function roundelTexture() {
    var c = root.document.createElement("canvas");
    c.width = 256; c.height = 256;
    var g = c.getContext("2d");
    g.clearRect(0, 0, 256, 256);
    g.beginPath(); g.arc(128, 128, 120, 0, Math.PI * 2);
    g.fillStyle = "#f3f5f7"; g.fill();
    g.lineWidth = 12; g.strokeStyle = "#14233c"; g.stroke();
    g.fillStyle = "#0e1116";
    g.font = "900 150px Arial, Helvetica, sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("00", 128, 146);
    var t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  /** The shell profile at z, interpolated between its stations. */
  function shellAt(stations, z) {
    for (var i = 0; i < stations.length - 1; i++) {
      var a = stations[i], b = stations[i + 1];
      if (z >= a.z && z <= b.z) {
        var t = (z - a.z) / (b.z - a.z);
        return {
          hw: a.hw + (b.hw - a.hw) * t, yBot: a.yBot + (b.yBot - a.yBot) * t,
          yTop: a.yTop + (b.yTop - a.yTop) * t, exp: a.exp + (b.exp - a.exp) * t, z: z,
        };
      }
    }
    return z < stations[0].z ? stations[0] : stations[stations.length - 1];
  }

  /** Half width of the shell at height y on a given profile. */
  function sideX(st, y) {
    var yc = (st.yTop + st.yBot) / 2, ry = (st.yTop - st.yBot) / 2, n = st.exp;
    var r = Math.min(1, Math.abs(y - yc) / ry);
    return st.hw * Math.pow(Math.max(0, 1 - Math.pow(r, n)), 1 / n);
  }

  /**
   * A decal patch that follows the body side: the side is a superellipse in
   * the cross section, so the patch is wrapped onto it instead of floating as
   * a flat card. z0..z1 along the car, y0..y1 up the side, side is +1 or -1.
   */
  function sideDecal(stations, z0, z1, y0, y1, side, off, sz, sy) {
    var cols = sz + 1, rows = sy + 1;
    var pos = new Float32Array(cols * rows * 3);
    var uv = new Float32Array(cols * rows * 2);
    for (var i = 0; i < cols; i++) {
      var z = z0 + (z1 - z0) * (i / sz);
      var st = shellAt(stations, z);
      for (var j = 0; j < rows; j++) {
        var y = y0 + (y1 - y0) * (j / sy);
        var k = (i * rows + j) * 3;
        pos[k] = side * (sideX(st, y) + off);
        pos[k + 1] = y;
        pos[k + 2] = z;
        var u = (i * rows + j) * 2;
        uv[u] = i / sz;
        uv[u + 1] = j / sy;
      }
    }
    var idx = [];
    for (i = 0; i < sz; i++) {
      for (j = 0; j < sy; j++) {
        var a = i * rows + j, b = (i + 1) * rows + j, c = a + 1, d = b + 1;
        // wind so the face normal points away from the body on both sides
        if (side > 0) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new T.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Loft a surface through cross sections along z.
   * Each station: { z, hw, yBot, yTop, exp }. The ring is a superellipse:
   * thick and flat on top and bottom, rounded at the shoulders.
   * thetaFrom/thetaTo allow an open shell (e.g. the painted roof); radial
   * offset pushes the shell slightly outward so it sits over another loft.
   */
  function loft(stations, segs, thetaFrom, thetaTo, radialOffset) {
    var closed = thetaFrom === undefined;
    var t0 = closed ? -Math.PI / 2 : thetaFrom; // seam under the car
    var t1 = closed ? t0 + Math.PI * 2 : thetaTo;
    var cols = closed ? segs : segs + 1;
    var rows = stations.length;
    var pos = new Float32Array(rows * cols * 3);
    var idx = [];
    var off = radialOffset || 0;
    for (var r = 0; r < rows; r++) {
      var st = stations[r];
      var yc = (st.yTop + st.yBot) / 2;
      var ry = (st.yTop - st.yBot) / 2 + off;
      var hw = st.hw + off;
      var n = st.exp || 3.4;
      for (var c = 0; c < cols; c++) {
        var th = t0 + (t1 - t0) * (c / segs);
        var cx = Math.cos(th), sy = Math.sin(th);
        var px = hw * Math.sign(cx) * Math.pow(Math.abs(cx), 2 / n);
        var py = yc + ry * Math.sign(sy) * Math.pow(Math.abs(sy), 2 / n);
        var i = (r * cols + c) * 3;
        pos[i] = px; pos[i + 1] = py; pos[i + 2] = st.z;
      }
    }
    for (r = 0; r < rows - 1; r++) {
      for (c = 0; c < segs; c++) {
        var a = r * cols + c;
        var b = r * cols + (closed ? (c + 1) % cols : c + 1);
        var d = (r + 1) * cols + c;
        var e = (r + 1) * cols + (closed ? (c + 1) % cols : c + 1);
        // outward winding: (a, b, d) and (b, e, d)
        idx.push(a, b, d, b, e, d);
      }
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  /** Close a closed-ring loft with centre fans at both ends, facing outwards. */
  function closeEnds(geo, stations, segs) {
    var posAttr = geo.attributes.position;
    var n = posAttr.count;
    var idx = Array.prototype.slice.call(geo.index.array);
    var tail = stations[0], nose = stations[stations.length - 1];
    var tailC = n, noseC = n + 1;
    var newPos = new Float32Array((n + 2) * 3);
    newPos.set(posAttr.array);
    newPos[tailC * 3] = 0; newPos[tailC * 3 + 1] = (tail.yTop + tail.yBot) / 2; newPos[tailC * 3 + 2] = tail.z;
    newPos[noseC * 3] = 0; newPos[noseC * 3 + 1] = (nose.yTop + nose.yBot) / 2; newPos[noseC * 3 + 2] = nose.z;
    var lastRow = (stations.length - 1) * segs;
    for (var c = 0; c < segs; c++) {
      var c2 = (c + 1) % segs;
      idx.push(tailC, c2, c); // tail fan, normal -z
      idx.push(noseC, lastRow + c, lastRow + c2); // nose fan, normal +z
    }
    geo.setAttribute("position", new T.BufferAttribute(newPos, 3));
    geo.setIndex(idx);
    // the old normal attribute is shorter than the new vertex list, and
    // computeVertexNormals reuses an existing one: drop it so it is rebuilt
    // at the right length (otherwise the two end-centre vertices normalize a
    // zero vector and leave NaN pixels on the paint)
    geo.deleteAttribute("normal");
    geo.computeVertexNormals();
    return geo;
  }

  /** Tyre profile points (radius, axial) for a lathe: rounded shoulders, flat tread. */
  function tyreGeometry(R, halfW) {
    var pts = [
      [R * 0.62, -halfW], [R * 0.84, -halfW], [R * 0.96, -halfW * 0.72],
      [R, -halfW * 0.3], [R, halfW * 0.3], [R * 0.96, halfW * 0.72],
      [R * 0.84, halfW], [R * 0.62, halfW],
    ].map(function (p) { return new T.Vector2(p[0], p[1]); });
    var g = new T.LatheGeometry(pts, 30);
    g.rotateZ(Math.PI / 2); // spin axis along x
    return g;
  }

  AR.createCar = function () {
    var group = new T.Group();
    var body = new T.Group();
    group.add(body);

    // GT race livery: silver body over a deep navy lower shell, race red wing
    var paint = new T.MeshPhysicalMaterial({
      color: 0xc2c8d0, metalness: 0.86, roughness: 0.26,
      clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.7,
      side: T.DoubleSide,
    });
    var paintDark = new T.MeshPhysicalMaterial({
      color: 0x22375c, metalness: 0.72, roughness: 0.3,
      clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.4,
      side: T.DoubleSide,
    });
    var livery = new T.MeshPhysicalMaterial({
      color: 0xcc1f1c, metalness: 0.5, roughness: 0.3,
      clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.3,
      side: T.DoubleSide,
    });
    var carbon = new T.MeshStandardMaterial({ color: 0x0d0f12, roughness: 0.42, metalness: 0.5, envMapIntensity: 1.0 });
    var glass = new T.MeshPhysicalMaterial({
      color: 0x0a1622, metalness: 0.35, roughness: 0.05,
      clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 2.0,
      side: T.DoubleSide,
    });
    var tyre = new T.MeshStandardMaterial({ color: 0x0e0f12, roughness: 0.95, metalness: 0.0 });
    var rim = new T.MeshStandardMaterial({ color: 0xcfd5dc, roughness: 0.22, metalness: 0.95, envMapIntensity: 1.4 });
    var rimDark = new T.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.45, metalness: 0.7 });
    var brakeMat = new T.MeshStandardMaterial({ color: 0x53585e, roughness: 0.6, metalness: 0.6 });
    var caliperMat = new T.MeshStandardMaterial({ color: 0xff3a14, roughness: 0.4, metalness: 0.3, emissive: 0x2a0700 });
    var headMat = new T.MeshStandardMaterial({ color: 0xfff8ec, emissive: 0xfff0cc, emissiveIntensity: 2.4, roughness: 0.2 });
    var tailMat = new T.MeshStandardMaterial({ color: 0xff2626, emissive: 0xff1212, emissiveIntensity: 0.9, roughness: 0.35 });
    var plateMat = new T.MeshStandardMaterial({ map: plateTexture(), roughness: 0.55, metalness: 0.1 });
    var roundelMat = new T.MeshStandardMaterial({
      map: roundelTexture(), roughness: 0.42, metalness: 0.12, alphaTest: 0.4,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });

    function add(geo, mat, x, y, z, rx, ry, rz, parent) {
      var m = new T.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (rx) m.rotation.x = rx;
      if (ry) m.rotation.y = ry;
      if (rz) m.rotation.z = rz;
      m.castShadow = true;
      m.receiveShadow = true;
      (parent || body).add(m);
      return m;
    }

    /* ------------------------------ main shell ------------------------------ */

    // lower body: narrow tail, wide rear haunches, waisted doors, front arches, tapered nose
    var SHELL = [
      { z: -2.18, hw: 0.80, yBot: 0.40, yTop: 0.84, exp: 3.6 },
      { z: -2.05, hw: 0.90, yBot: 0.35, yTop: 0.95, exp: 3.6 },
      { z: -1.62, hw: 0.955, yBot: 0.30, yTop: 0.995, exp: 3.4 },
      { z: -1.02, hw: 0.965, yBot: 0.28, yTop: 0.965, exp: 3.3 },
      { z: -0.3, hw: 0.935, yBot: 0.27, yTop: 0.925, exp: 3.3 },
      { z: 0.42, hw: 0.945, yBot: 0.27, yTop: 0.905, exp: 3.3 },
      { z: 1.1, hw: 0.955, yBot: 0.28, yTop: 0.855, exp: 3.4 },
      { z: 1.68, hw: 0.89, yBot: 0.30, yTop: 0.775, exp: 3.5 },
      { z: 2.04, hw: 0.795, yBot: 0.34, yTop: 0.675, exp: 3.6 },
      { z: 2.2, hw: 0.56, yBot: 0.40, yTop: 0.575, exp: 3.8 },
    ];
    var shellGeo = loft(SHELL, 28);
    closeEnds(shellGeo, SHELL, 28);
    var shellMesh = add(shellGeo, paint, 0, 0, 0);
    shellMesh.castShadow = true;

    // glass cabin: fastback rear screen, roof, raked windscreen
    var CABIN = [
      { z: -1.64, hw: 0.60, yBot: 0.84, yTop: 0.90, exp: 3.0 },
      { z: -1.3, hw: 0.70, yBot: 0.84, yTop: 1.07, exp: 3.0 },
      { z: -0.85, hw: 0.705, yBot: 0.84, yTop: 1.30, exp: 2.9 },
      { z: -0.3, hw: 0.69, yBot: 0.84, yTop: 1.395, exp: 2.9 },
      { z: 0.22, hw: 0.705, yBot: 0.84, yTop: 1.36, exp: 2.9 },
      { z: 0.64, hw: 0.73, yBot: 0.84, yTop: 1.13, exp: 3.0 },
      { z: 1.0, hw: 0.77, yBot: 0.84, yTop: 0.875, exp: 3.1 },
    ];
    add(loft(CABIN, 24), glass, 0, 0, 0);

    // painted roof shell sitting 1.8 cm proud of the glass, top arc only
    var ROOF = [
      { z: -1.0, hw: 0.705, yBot: 0.84, yTop: 1.255, exp: 2.9 },
      { z: -0.72, hw: 0.7, yBot: 0.84, yTop: 1.345, exp: 2.9 },
      { z: -0.3, hw: 0.692, yBot: 0.84, yTop: 1.4, exp: 2.9 },
      { z: 0.14, hw: 0.708, yBot: 0.84, yTop: 1.372, exp: 2.9 },
      { z: 0.34, hw: 0.716, yBot: 0.84, yTop: 1.31, exp: 2.9 },
    ];
    add(loft(ROOF, 20, Math.PI * 0.1, Math.PI * 0.9, 0.018), paint, 0, 0, 0);
    // race-red stripe down the centre of the roof, following the same arc
    add(loft(ROOF, 6, Math.PI * 0.44, Math.PI * 0.56, 0.027), livery, 0, 0, 0);

    // navy lower shell: the bottom arc of the same body, 1.2 cm proud, so the
    // two-tone split runs along the sills and under the wheel arches
    var BAND = SHELL.map(function (st) {
      return { z: st.z, hw: st.hw, yBot: st.yBot, yTop: Math.min(0.74, st.yTop - 0.03), exp: st.exp };
    });
    add(loft(BAND, 26, -Math.PI * 0.99, -Math.PI * 0.01, 0.014), paintDark, 0, 0, 0);

    // A and C pillars along the screen edges
    add(new T.BoxGeometry(0.055, 0.05, 0.9), paintDark, 0.655, 1.11, 0.585, 0.55, 0, 0.16);
    add(new T.BoxGeometry(0.055, 0.05, 0.9), paintDark, -0.655, 1.11, 0.585, 0.55, 0, -0.16);
    add(new T.BoxGeometry(0.06, 0.05, 0.86), paintDark, 0.645, 1.1, -1.22, -0.47, 0, 0.1);
    add(new T.BoxGeometry(0.06, 0.05, 0.86), paintDark, -0.645, 1.1, -1.22, -0.47, 0, -0.1);
    // roof antenna
    add(new T.CylinderGeometry(0.008, 0.016, 0.22, 6), carbon, 0, 1.47, -0.72, -0.5);

    /* ------------------------------ wheel arches ------------------------------ */

    var archGeo = new T.TorusGeometry(0.445, 0.05, 8, 20, Math.PI);
    var flareGeo = new T.TorusGeometry(0.475, 0.062, 9, 22, Math.PI);
    [[0.93, 1.34], [-0.93, 1.34], [0.94, -1.36], [-0.94, -1.36]].forEach(function (p) {
      // the torus arc lies in the xy plane; rotate it into the car's side plane
      add(archGeo, carbon, p[0], 0.375, p[1], 0, Math.PI / 2, 0);
      // painted wide-body flare standing 5 cm proud of the body side
      add(flareGeo, paint, Math.sign(p[0]) * 0.985, 0.385, p[1], 0, Math.PI / 2, 0);
    });

    /* ------------------------------ aero and trim ------------------------------ */

    // front splitter, side skirts, rear diffuser with fins
    add(new T.BoxGeometry(1.72, 0.05, 0.44), carbon, 0, 0.285, 2.0);
    add(new T.BoxGeometry(0.07, 0.1, 2.3), carbon, 0.935, 0.285, -0.02);
    add(new T.BoxGeometry(0.07, 0.1, 2.3), carbon, -0.935, 0.285, -0.02);
    add(new T.BoxGeometry(1.66, 0.2, 0.3), carbon, 0, 0.37, -2.12);
    [-0.58, -0.2, 0.2, 0.58].forEach(function (fx) {
      add(new T.BoxGeometry(0.035, 0.15, 0.32), carbon, fx, 0.3, -2.1);
    });
    // twin kidney grille with chrome surround, and side intakes
    [1, -1].forEach(function (s) {
      add(new T.BoxGeometry(0.42, 0.23, 0.06), carbon, s * 0.235, 0.56, 2.15);
      add(new T.BoxGeometry(0.46, 0.025, 0.075), rim, s * 0.235, 0.68, 2.14);
      add(new T.BoxGeometry(0.46, 0.025, 0.075), rim, s * 0.235, 0.445, 2.14);
      add(new T.BoxGeometry(0.025, 0.26, 0.075), rim, s * 0.47, 0.56, 2.14);
      add(new T.BoxGeometry(0.025, 0.26, 0.075), rim, s * 0.012, 0.56, 2.14);
    });
    add(new T.BoxGeometry(0.98, 0.12, 0.07), carbon, 0, 0.345, 2.16);
    // dive planes (canards) on the front corners
    [1, -1].forEach(function (s) {
      add(new T.BoxGeometry(0.05, 0.02, 0.26), livery, s * 0.83, 0.55, 1.94, 0, 0, s * 0.25);
      add(new T.BoxGeometry(0.05, 0.02, 0.24), livery, s * 0.9, 0.47, 1.9, 0, 0, s * 0.25);
    });
    add(new T.BoxGeometry(0.05, 0.17, 0.44), carbon, 0.9, 0.6, -0.66, 0, 0, 0.1);
    add(new T.BoxGeometry(0.05, 0.17, 0.44), carbon, -0.9, 0.6, -0.66, 0, 0, -0.1);
    // hood vents
    add(new T.BoxGeometry(0.34, 0.02, 0.2), carbon, 0.4, 0.79, 1.5, -0.16);
    add(new T.BoxGeometry(0.34, 0.02, 0.2), carbon, -0.4, 0.79, 1.5, -0.16);

    // tall rear wing on two swan uprights: red plane, carbon endplates and a
    // gurney flap, the signature of the reference racer
    [0.54, -0.54].forEach(function (sx) {
      add(new T.BoxGeometry(0.05, 0.40, 0.17), carbon, sx, 1.14, -2.0, 0.1);
      add(new T.BoxGeometry(0.09, 0.06, 0.2), carbon, sx, 0.965, -2.03, 0.1);
    });
    add(new T.BoxGeometry(1.74, 0.05, 0.38), livery, 0, 1.34, -2.06, -0.2);
    add(new T.BoxGeometry(1.74, 0.07, 0.03), carbon, 0, 1.395, -2.21, -0.2);
    add(new T.BoxGeometry(0.035, 0.3, 0.44), carbon, 0.885, 1.345, -2.06, -0.2);
    add(new T.BoxGeometry(0.035, 0.3, 0.44), carbon, -0.885, 1.345, -2.06, -0.2);
    // race number on the outside face of each wing endplate
    [1, -1].forEach(function (side) {
      var ep = new T.Mesh(new T.PlaneGeometry(0.26, 0.26), roundelMat);
      ep.position.set(side * 0.906, 1.345, -2.06);
      ep.rotation.y = side * Math.PI / 2;
      ep.castShadow = false;
      body.add(ep);
    });
    // ducktail lip along the boot edge under the wing
    add(new T.BoxGeometry(1.36, 0.035, 0.15), paintDark, 0, 0.985, -2.06, 0.22);
    // shark-fin aerial on the roof
    add(new T.BoxGeometry(0.045, 0.06, 0.3), paintDark, 0, 1.42, -0.72, -0.35);

    // mirrors on short arms
    [1, -1].forEach(function (s) {
      add(new T.BoxGeometry(0.1, 0.03, 0.06), carbon, s * 0.9, 0.95, 0.52);
      add(new T.BoxGeometry(0.2, 0.085, 0.12), livery, s * 1.0, 0.99, 0.5);
      add(new T.BoxGeometry(0.16, 0.05, 0.02), glass, s * 1.0, 0.99, 0.565);
    });

    /* ------------------------------ lamps ------------------------------ */

    // swept headlight lenses following the nose taper
    var lensGeo = new T.SphereGeometry(1, 18, 10);
    [1, -1].forEach(function (s) {
      var lens = add(lensGeo, headMat, s * 0.6, 0.655, 2.06, -0.3, s * -0.34, 0);
      lens.scale.set(0.21, 0.05, 0.11);
      var drl = add(new T.BoxGeometry(0.3, 0.022, 0.05), headMat, s * 0.6, 0.585, 2.125, -0.3, s * -0.3, 0);
      drl.castShadow = false;
      // dark housing behind the lens
      var hs = add(lensGeo, carbon, s * 0.6, 0.66, 2.04, -0.3, s * -0.34, 0);
      hs.scale.set(0.235, 0.062, 0.125);
    });

    // full-width tail light bar with two brighter blocks
    add(new T.BoxGeometry(1.28, 0.03, 0.04), tailMat, 0, 0.885, -2.16);
    add(new T.BoxGeometry(0.56, 0.08, 0.05), tailMat, 0.58, 0.86, -2.165);
    add(new T.BoxGeometry(0.56, 0.08, 0.05), tailMat, -0.58, 0.86, -2.165);

    // twin exhausts with dark inner tips
    var exGeo = new T.CylinderGeometry(0.05, 0.058, 0.16, 14);
    var exIn = new T.CylinderGeometry(0.038, 0.038, 0.17, 12);
    [0.3, 0.46, -0.3, -0.46].forEach(function (x) {
      add(exGeo, rim, x, 0.42, -2.19, Math.PI / 2);
      add(exIn, carbon, x, 0.42, -2.2, Math.PI / 2);
    });
    // boot badge and tailgate shut line
    add(new T.BoxGeometry(0.16, 0.03, 0.02), rim, 0, 0.93, -2.17);
    add(new T.BoxGeometry(1.5, 0.012, 0.02), carbon, 0, 0.79, -2.17);

    // number plate on the tail
    var plate = new T.Mesh(new T.PlaneGeometry(0.56, 0.14), plateMat);
    plate.position.set(0, 0.62, -2.175);
    plate.rotation.y = Math.PI;
    body.add(plate);

    /* ------------------------------ wheels ------------------------------ */

    var R = 0.372;
    var tyreG = tyreGeometry(R, 0.138);
    var barrelG = new T.CylinderGeometry(0.243, 0.243, 0.276, 26);
    barrelG.rotateZ(Math.PI / 2);
    var lipG = new T.TorusGeometry(0.243, 0.016, 6, 26);
    lipG.rotateY(Math.PI / 2);
    var discG = new T.CylinderGeometry(0.2, 0.2, 0.026, 22);
    discG.rotateZ(Math.PI / 2);
    var capG = new T.CylinderGeometry(0.055, 0.055, 0.3, 12);
    capG.rotateZ(Math.PI / 2);
    var spokeG = new T.BoxGeometry(0.036, 0.2, 0.048);
    spokeG.translate(0, 0.145, 0);
    var calG = new T.BoxGeometry(0.07, 0.13, 0.09);

    function wheel(x, z, side) {
      var pivot = new T.Group();
      pivot.position.set(x, R + 0.005, z);
      var spin = new T.Group();
      var t = new T.Mesh(tyreG, tyre);
      t.castShadow = true;
      spin.add(t);
      spin.add(new T.Mesh(barrelG, rimDark));
      var lip = new T.Mesh(lipG, rim);
      lip.position.x = side * 0.138;
      spin.add(lip);
      var disc = new T.Mesh(discG, brakeMat);
      disc.position.x = side * 0.02;
      spin.add(disc);
      for (var k = 0; k < 5; k++) {
        for (var j = -1; j <= 1; j += 2) {
          var sp = new T.Mesh(spokeG, rim);
          sp.rotation.x = (k / 5) * Math.PI * 2 + j * 0.11;
          sp.position.x = side * 0.125;
          spin.add(sp);
        }
      }
      var cap = new T.Mesh(capG, livery);
      spin.add(cap);
      var cal = new T.Mesh(calG, caliperMat);
      cal.position.set(side * 0.03, 0.13, -0.09);
      spin.add(cal);
      pivot.add(spin);
      group.add(pivot);
      return { pivot: pivot, spin: spin };
    }
    var fl = wheel(-0.865, 1.34, -1), fr = wheel(0.865, 1.34, 1);
    var rl = wheel(-0.87, -1.36, -1), rr = wheel(0.87, -1.36, 1);

    // race number roundels, wrapped onto both doors
    [1, -1].forEach(function (side) {
      var rg = sideDecal(SHELL, -0.29, 0.11, 0.40, 0.80, side, 0.016, 8, 8);
      var rm = new T.Mesh(rg, roundelMat);
      rm.castShadow = false;
      rm.receiveShadow = true;
      body.add(rm);
      // a red pinstripe from the nose to the tail along the shoulder
      var sg = sideDecal(SHELL, -2.0, 1.0, 0.80, 0.835, side, 0.012, 14, 1);
      var sm = new T.Mesh(sg, livery);
      sm.castShadow = false;
      body.add(sm);
    });

    // soft headlight beam thrown down the road ahead
    var head = new T.SpotLight(0xfff0d2, 220, 90, 0.52, 0.7, 1.5);
    head.position.set(0, 0.72, 2.05);
    var headTarget = new T.Object3D();
    headTarget.position.set(0, -0.5, 26);
    body.add(head);
    body.add(headTarget);
    head.target = headTarget;

    // the whole car is built at 1.0 m units; scaling to 1.2 gives the racer
    // the presence the reference has next to the 11 m carriageway
    var SCALE = 1.2;
    group.scale.setScalar(SCALE);

    var carApi = {
      group: group,
      scale: SCALE,
      body: body,
      tailMat: tailMat,
      headMat: headMat,
      frontWheels: [fl, fr],
      allWheels: [fl, fr, rl, rr],
      /** Sync the meshes with the physics state. */
      update: function (car, groundY, grade, steerAngle) {
        group.position.set(car.x, groundY, car.z);
        group.rotation.y = car.yaw;
        // nose rises on an uphill grade (rotation.x negative lifts +Z)
        group.rotation.x = -Math.atan(grade);
        // chassis pitch under braking / throttle, roll under cornering load
        body.rotation.x = clamp(-car.accelLong * 0.0022, -0.055, 0.06);
        body.rotation.z = clamp(-car.accelLat * 0.0052, -0.085, 0.085);
        body.position.y = Math.abs(car.accelLat) * 0.0006;
        var spin = car.wheelSpin;
        for (var i = 0; i < carApi.allWheels.length; i++) {
          carApi.allWheels[i].spin.rotation.x = car.handbrake && i >= 2 ? spin * 0.2 : spin;
        }
        fl.pivot.rotation.y = steerAngle;
        fr.pivot.rotation.y = steerAngle;
        carApi.tailMat.emissiveIntensity = car.braking ? 4.0 : 0.9;
      },
    };
    return carApi;
  };
})(typeof window !== "undefined" ? window : globalThis);
