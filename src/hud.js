/*
 * Ridge Runner - HUD drawing: the speedometer arc and the minimap, both on
 * small 2D canvases. Text pills are written by main.js.
 */
(function (root) {
  "use strict";
  var AR = (root.AR = root.AR || {});
  var formatTime = AR.formatTime;

  AR.createHUD = function (course) {
    var path = course.path;
    var speedo = root.document.getElementById("speedo");
    var sctx = speedo.getContext("2d");
    var mini = root.document.getElementById("minimap");
    var mctx = mini.getContext("2d");

    // precompute the minimap polyline in canvas pixels
    var b = path.bounds;
    var pad = 14;
    var w = mini.width, h = mini.height;
    var spanX = b.maxX - b.minX, spanZ = b.maxZ - b.minZ;
    var scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
    var offX = (w - spanX * scale) / 2 - b.minX * scale;
    var offZ = (h - spanZ * scale) / 2 - b.minZ * scale;
    var pts = [];
    for (var i = 0; i < path.count; i += 10) pts.push([path.x[i] * scale + offX, path.z[i] * scale + offZ]);
    function toMap(x, z) { return [x * scale + offX, z * scale + offZ]; }
    var startPt = toMap(path.x[0], path.z[0]);

    function drawMinimap(car) {
      mctx.clearRect(0, 0, w, h);
      // faint course fill
      mctx.beginPath();
      for (i = 0; i < pts.length; i++) (i ? mctx.lineTo : mctx.moveTo).call(mctx, pts[i][0], pts[i][1]);
      mctx.closePath();
      mctx.fillStyle = "rgba(140, 200, 255, 0.07)";
      mctx.fill();
      // road line
      mctx.beginPath();
      for (i = 0; i < pts.length; i++) (i ? mctx.lineTo : mctx.moveTo).call(mctx, pts[i][0], pts[i][1]);
      mctx.closePath();
      mctx.lineJoin = "round";
      mctx.strokeStyle = "rgba(240, 250, 255, 0.85)";
      mctx.lineWidth = 2.4;
      mctx.stroke();
      // start line
      mctx.fillStyle = "#9dffd0";
      mctx.beginPath();
      mctx.arc(startPt[0], startPt[1], 3, 0, Math.PI * 2);
      mctx.fill();
      // car marker with a heading tick
      if (car) {
        var p = toMap(car.x, car.z);
        var fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
        mctx.strokeStyle = "#ffb06a";
        mctx.lineWidth = 2;
        mctx.beginPath();
        mctx.moveTo(p[0], p[1]);
        mctx.lineTo(p[0] + fx * 9, p[1] + fz * 9);
        mctx.stroke();
        mctx.fillStyle = "#ff7a2f";
        mctx.beginPath();
        mctx.arc(p[0], p[1], 4.2, 0, Math.PI * 2);
        mctx.fill();
        mctx.strokeStyle = "#ffffff";
        mctx.lineWidth = 1.6;
        mctx.stroke();
      }
    }

    var MAX_KMH = 240;
    function drawSpeedo(kmh, gear) {
      var W = speedo.width, H = speedo.height;
      sctx.clearRect(0, 0, W, H);
      var cx = W / 2, cy = H - 28;
      var r = 82;
      var a0 = Math.PI * 1.02, a1 = Math.PI * 1.98; // left to right over the top
      var frac = Math.max(0, Math.min(1, kmh / MAX_KMH));

      // track
      sctx.lineCap = "round";
      sctx.lineWidth = 9;
      sctx.strokeStyle = "rgba(255,255,255,0.14)";
      sctx.beginPath();
      sctx.arc(cx, cy, r, a0, a1);
      sctx.stroke();

      // ticks every 20 km/h
      sctx.lineWidth = 2;
      for (var k = 0; k <= 12; k++) {
        var f = k / 12;
        var a = a0 + (a1 - a0) * f;
        var r0 = r - 12, r1 = r - (k % 2 === 0 ? 20 : 16);
        sctx.strokeStyle = f <= frac ? "rgba(255, 200, 150, 0.95)" : "rgba(255,255,255,0.28)";
        sctx.beginPath();
        sctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        sctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        sctx.stroke();
      }

      // filled arc
      var grad = sctx.createLinearGradient(cx - r, 0, cx + r, 0);
      grad.addColorStop(0, "#59e3f2");
      grad.addColorStop(0.55, "#ffd23f");
      grad.addColorStop(1, "#ff4f6a");
      sctx.lineWidth = 9;
      sctx.strokeStyle = grad;
      sctx.shadowColor = "rgba(255, 150, 70, 0.6)";
      sctx.shadowBlur = 12;
      sctx.beginPath();
      sctx.arc(cx, cy, r, a0, a0 + (a1 - a0) * frac);
      sctx.stroke();
      sctx.shadowBlur = 0;

      // needle dot at the tip
      var ta = a0 + (a1 - a0) * frac;
      sctx.fillStyle = "#ffffff";
      sctx.beginPath();
      sctx.arc(cx + Math.cos(ta) * r, cy + Math.sin(ta) * r, 5, 0, Math.PI * 2);
      sctx.fill();

      // digits
      sctx.textAlign = "center";
      sctx.fillStyle = "#ffffff";
      sctx.font = "800 44px 'Segoe UI', Arial, sans-serif";
      sctx.fillText(String(Math.round(kmh)), cx - 4, cy - 14);
      sctx.font = "700 12px 'Segoe UI', Arial, sans-serif";
      sctx.fillStyle = "rgba(200, 228, 245, 0.85)";
      sctx.fillText("km/h", cx, cy - 52);

      // gear badge
      var gx = W - 34, gy = H - 34;
      sctx.fillStyle = "rgba(255,255,255,0.12)";
      sctx.beginPath();
      sctx.arc(gx, gy, 19, 0, Math.PI * 2);
      sctx.fill();
      sctx.strokeStyle = "rgba(160,220,255,0.4)";
      sctx.lineWidth = 1.5;
      sctx.stroke();
      sctx.fillStyle = "#ffd23f";
      sctx.font = "800 22px 'Segoe UI', Arial, sans-serif";
      sctx.fillText(String(gear), gx, gy + 8);
    }

    return { drawMinimap: drawMinimap, drawSpeedo: drawSpeedo, formatTime: formatTime };
  };
})(typeof window !== "undefined" ? window : globalThis);
