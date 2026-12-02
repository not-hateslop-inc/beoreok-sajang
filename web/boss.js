const SIZE = 627;
const TOP_MARGIN = 70;
const poseNames = ["idle", "smile", "hearts", "growl", "roar"];
const POSE = Object.fromEntries(poseNames.map((name, index) => [name, index]));
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
// This crop covers the changed eye pixels in all five 1024px sprites.
const blinkCrop = [528, 164, 176, 132];

/* Seconds, target pose, expression strength, head lift, lean in, head tilt.
   The final keyframe holds one texture so the resting pose has a single outline. */
const choreography = {
  idle: [[0,"idle",0,0,0,0], [.19,"idle",0,-5,0,-3], [.36,"idle",0,3,1,1.4], [.72,"idle",0,0,0,0]],
  smile: [[0,"idle",0,0,0,0], [.20,"smile",.67,3,4,-2], [.48,"smile",1,5,5,-8], [1.32,"smile",.78,3,4,-5], [2.03,"smile",.62,2,2,-2]],
  hearts: [[0,"idle",0,0,0,0], [.16,"smile",.65,-4,0,4], [.41,"hearts",1,13,7,-11], [.72,"hearts",.87,5,6,7], [1.02,"hearts",1,11,8,-5], [1.58,"hearts",.72,4,3,-3], [2.25,"smile",1,4,3,-3]],
  growl: [[0,"idle",0,0,0,0], [.23,"growl",.76,-7,4,5], [.52,"growl",1,-12,8,-4], [.72,"growl",.89,-10,7,3], [1.14,"growl",.9,-9,6,2], [1.83,"growl",.52,-3,2,1]],
  roar: [[0,"idle",0,0,0,0], [.18,"growl",.75,-13,0,-6], [.41,"growl",1,-9,3,7], [.68,"roar",1,11,37,-10], [.85,"roar",.91,9,30,5], [1.02,"roar",1,10,29,-3], [1.41,"roar",.72,1,19,2], [1.83,"growl",.91,-6,7,-3], [2.55,"growl",.81,-4,5,-2]],
};
const thinking = [[0,"idle",0,0,0,0], [.36,"growl",.13,-4,1,-6], [.69,"growl",.09,-3,1,-2]];

const mix = (a, b, t) => a + (b-a)*t;
const smooth = t => t*t*(3 - 2*t);

function profile(key, singleTexture = false) {
  const [time, name, strength, lift, lean, tilt] = key;
  const weights = new Float32Array(poseNames.length);
  weights[0] = 1 - strength;
  weights[POSE[name]] += strength;
  const textureWeights = singleTexture ? new Float32Array(poseNames.length) : weights;
  if (singleTexture) textureWeights[POSE[name]] = 1;
  return { time, weights, textureWeights, lift, lean, tilt };
}

for (const name of poseNames) {
  const keys = choreography[name];
  choreography[name] = keys.map((key, index) => profile(key, index === keys.length - 1));
}
const thinkingMotion = thinking.map(key => profile(key));

function interpolatePose(from, to, progress) {
  return {
    weights: from.weights.map((value, i) => mix(value, to.weights[i], progress)),
    textureWeights: from.textureWeights.map((value, i) => mix(value, to.textureWeights[i], progress)),
    lift: mix(from.lift, to.lift, progress),
    lean: mix(from.lean, to.lean, progress),
    tilt: mix(from.tilt, to.tilt, progress),
  };
}

function sample(keys, elapsed) {
  const end = keys[keys.length-1];
  const index = keys.findIndex(key => elapsed < key.time);
  if (index === -1) return end;
  const from = keys[index-1];
  const to = keys[index];
  const progress = smooth((elapsed-from.time)/(to.time-from.time));
  return interpolatePose(from, to, progress);
}

function loadImage(url) {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}

function makeBlinkAtlas(texturePairs) {
  const [x, y, width, height] = blinkCrop;
  const atlas = document.createElement("canvas");
  atlas.width = width;
  atlas.height = height * texturePairs.length;
  const ctx = atlas.getContext("2d");
  texturePairs.forEach(([, closed], i) => {
    ctx.drawImage(closed, x, y, width, height, 0, i * height, width, height);
  });
  return atlas;
}

const vertexShader = [
  "attribute vec2 a_position, a_uv0, a_uv1, a_uv2, a_uv3, a_uv4;",
  "varying mediump vec2 v_uv0, v_uv1, v_uv2, v_uv3, v_uv4;",
  "void main() {",
  "  gl_Position = vec4(a_position, 0.0, 1.0);",
  "  v_uv0 = a_uv0; v_uv1 = a_uv1; v_uv2 = a_uv2; v_uv3 = a_uv3; v_uv4 = a_uv4;",
  "}"
].join("\n");

const fragmentShader = [
  "precision mediump float;",
  "varying mediump vec2 v_uv0, v_uv1, v_uv2, v_uv3, v_uv4;",
  "uniform sampler2D u_tex0, u_tex1, u_tex2, u_tex3, u_tex4;",
  "uniform sampler2D u_blinkAtlas;",
  "uniform float u_weights[5], u_blink;",
  "uniform vec4 u_mouth, u_blinkCrop;",
  "vec4 withBlink(vec4 color, vec2 uv, float pose) {",
  "  vec2 pixel = uv * 1024.0 - u_blinkCrop.xy;",
  "  if (u_blink <= 0.0 || any(lessThan(pixel, vec2(0.5))) ||",
  "      any(greaterThan(pixel, u_blinkCrop.zw - vec2(0.5)))) return color;",
  "  vec2 atlasUV = (pixel + vec2(0.0, pose * u_blinkCrop.w)) / (u_blinkCrop.zw * vec2(1.0, 5.0));",
  "  return mix(color, texture2D(u_blinkAtlas, atlasUV), u_blink);",
  "}",
  "void main() {",
  "  vec4 resting = withBlink(texture2D(u_tex0,v_uv0), v_uv0, 0.0);",
  "  vec4 smile = withBlink(texture2D(u_tex1,v_uv1), v_uv1, 1.0);",
  "  vec4 delighted = withBlink(texture2D(u_tex2,v_uv2), v_uv2, 2.0);",
  "  vec4 growl = withBlink(texture2D(u_tex3,v_uv3), v_uv3, 3.0);",
  "  vec4 roar = withBlink(texture2D(u_tex4,v_uv4), v_uv4, 4.0);",
  "  vec4 weights = pow(vec4(u_weights[0],u_weights[1],u_weights[2],u_weights[3]),vec4(1.4));",
  "  float roarWeight = pow(u_weights[4],1.4);",
  "  float total = dot(weights,vec4(1.0)) + roarWeight;",
  "  vec4 color = (weights.x*resting + weights.y*smile + weights.z*delighted + weights.w*growl + roarWeight*roar) / total;",
  "  vec2 p = v_uv0 * 627.0;",
  "  float lips = 1.0 - smoothstep(0.65,1.16,length((p-u_mouth.xy)/u_mouth.zw));",
  "  float opened = u_weights[2]+u_weights[4];",
  "  vec4 inside = (u_weights[2]*delighted+u_weights[4]*roar)/max(0.001,opened);",
  "  gl_FragColor = mix(color,inside,lips*smoothstep(0.045,0.31,opened));",
  "}"
].join("\n");

function prepareProgram(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexShader], [gl.FRAGMENT_SHADER, fragmentShader]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  return program;
}

function putAttribute(gl, program, name, data, usage) {
  const buffer = gl.createBuffer();
  const binding = gl.getAttribLocation(program, name);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, usage);
  gl.enableVertexAttribArray(binding);
  gl.vertexAttribPointer(binding, 2, gl.FLOAT, false, 0, 0);
  return buffer;
}

function makeWebGL(canvas, mesh, texturePairs) {
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: true });
  if (!gl) return null;
  const program = prepareProgram(gl);
  const order = mesh.triangles.flat();
  const verts = new Float32Array(2 * order.length);

  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  function putTexture(image, unit, name) {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
  }
  texturePairs.forEach(([open], i) => {
    putTexture(open, i, "u_tex" + i);
    const uvMap = new Float32Array(order.flatMap(index => mesh.points[index][i].map(value => value/SIZE)));
    putAttribute(gl, program, "a_uv"+i, uvMap, gl.STATIC_DRAW);
  });
  putTexture(makeBlinkAtlas(texturePairs), texturePairs.length, "u_blinkAtlas");
  const buffer = putAttribute(gl, program, "a_position", verts, gl.DYNAMIC_DRAW);
  const weightUniform = gl.getUniformLocation(program, "u_weights[0]");
  const blinkUniform = gl.getUniformLocation(program, "u_blink");
  gl.uniform4fv(gl.getUniformLocation(program, "u_blinkCrop"), blinkCrop);
  gl.uniform4fv(gl.getUniformLocation(program, "u_mouth"), mesh.features.mouth);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);

  return (positions, weights, blink) => {
    for (let i=0; i<order.length; i++) {
      const p = positions[order[i]];
      verts[i*2] = p[0] * (2/SIZE) - 1;
      verts[i*2+1] = 1 - (p[1]+TOP_MARGIN) * (2/(SIZE+TOP_MARGIN));
    }
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts);
    gl.uniform1fv(weightUniform, weights);
    gl.uniform1f(blinkUniform, blink);
    gl.drawArrays(gl.TRIANGLES, 0, order.length);
  };
}

function makeCanvas(canvas, mesh, texturePairs) {
  const ctx = canvas.getContext("2d");
  const trianglesByPose = poseNames.map((_, pose) => mesh.triangles.map(triangle => {
    const points = triangle.map(index => mesh.points[index][pose]);
    const [[x0,y0],[x1,y1],[x2,y2]] = points;
    const inverse = 1 / ((x1-x0)*(y2-y0)-(x2-x0)*(y1-y0));
    return { points, inverse };
  }));
  const scale = canvas.width / SIZE;

  return (positions, weights, blink) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "lighter";
    for (const [i, weight] of weights.entries()) {
      if (weight < .008) continue;
      const [open, closed] = texturePairs[i];
      const openWeight = weight * (1 - blink);
      const closedWeight = weight * blink;
      for (const [j, triangle] of mesh.triangles.entries()) {
        const [[u0,v0],[u1,v1],[u2,v2]] = triangle.map(index => positions[index]);
        const { points: [[x0,y0],[x1,y1],[x2,y2]], inverse } = trianglesByPose[i][j];
        const a = ((u1-u0)*(y2-y0)-(u2-u0)*(y1-y0))*inverse;
        const b = ((v1-v0)*(y2-y0)-(v2-v0)*(y1-y0))*inverse;
        const c = ((u2-u0)*(x1-x0)-(u1-u0)*(x2-x0))*inverse;
        const d = ((v2-v0)*(x1-x0)-(v1-v0)*(x2-x0))*inverse;
        ctx.save();
        ctx.setTransform(scale, 0, 0, scale, 0, TOP_MARGIN*scale);
        ctx.beginPath();
        ctx.moveTo(u0,v0);
        ctx.lineTo(u1,v1);
        ctx.lineTo(u2,v2);
        ctx.closePath();
        ctx.clip();
        ctx.transform(a,b,c,d,u0-a*x0-c*y0,v0-b*x0-d*y0);
        if (openWeight > 0) {
          ctx.globalAlpha = openWeight;
          ctx.drawImage(open,0,0,SIZE,SIZE);
        }
        if (closedWeight > 0) {
          ctx.globalAlpha = closedWeight;
          ctx.drawImage(closed,0,0,SIZE,SIZE);
        }
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  };
}

export async function makeBoss(canvas, onReactionEnd) {
  const art = new URL("./assets/upper-body/", import.meta.url);
  const [texturePairs, mesh] = await Promise.all([
    Promise.all(poseNames.map(name => {
      const open = loadImage(new URL(name + ".webp", art));
      const closed = loadImage(new URL(name + "-eyes-closed.webp", art)).catch(() => open);
      return Promise.all([open, closed]);
    })),
    fetch(new URL("mesh.json", art)).then(response => {
      if (!response.ok) throw Error("Unable to load the upper-body mesh.");
      return response.json();
    }),
  ]);
  const renderGL = makeWebGL(canvas, mesh, texturePairs);
  const render = renderGL || makeCanvas(canvas, mesh, texturePairs);
  canvas.dataset.renderer = renderGL ? "webgl" : "canvas";
  const start = performance.now()/1000;
  let mode = "idle";
  let reactionPlaying = false;
  let out = choreography.idle[0];
  let from = out;
  let began = start - 1;
  let nextBlink = start + 1.6;
  let blinkStart = -10;
  let mane = 0;
  let previous = start;

  const positions = mesh.points.map(() => [0,0]);
  const controls = mesh.points.map((poses, i) => {
    const [x,y] = poses[0];
    const distance = Math.abs(x-mesh.features.centerX);
    const rim = Math.min(1, Math.max(0,(distance-61)/137));
    const head = smooth(Math.min(1,Math.max(0,(363-y)/156)));
    const shoulder = Math.exp(-((y-322)**2)/(2*55**2)) * (.32+.68*rim);
    const arm = Math.exp(-((y-471)**2)/(2*73**2));
    return { head, rim: i < mesh.boundaryCount ? 0 : rim, shoulder, arm };
  });

  function play(next, { animate = false } = {}) {
    mode = next;
    reactionPlaying = animate;
    from = out;
    began = performance.now()/1000;
  }

  function tick(ms) {
    requestAnimationFrame(tick);
    const now = ms/1000;
    const time = now-start;
    const elapsed = Math.max(0,now-began);
    const dt = Math.min(.05, Math.max(0, now-previous));
    previous = now;
    const reduced = motionPreference.matches;
    const isThinking = mode === "thinking";
    const keys = isThinking ? thinkingMotion : choreography[mode];
    const restingPose = keys.at(-1);
    const animating = reactionPlaying && !reduced;
    const to = animating || (isThinking && !reduced) ? sample(keys, elapsed) : restingPose;
    const catchup = reduced ? 1 : smooth(Math.min(1,elapsed/.19));
    out = catchup < 1 ? interpolatePose(from, to, catchup) : to;
    if (!reduced && now > nextBlink) {
      blinkStart = now;
      nextBlink = now + 3.2 + .9*Math.sin(time*1.73) + .55*Math.cos(time*.63);
    }
    const blinkTime = now - blinkStart;
    const blink = reduced ? 0 : smooth(Math.max(0, Math.min(1, blinkTime/.05, (.18-blinkTime)/.07)));
    const breath = reduced ? 0 : Math.sin(time*1.85);
    const sway = reduced ? 0 : Math.sin(time*1.16)*2.2;
    const gesture = reduced ? 0 : out.tilt + sway;
    mane = mix(mane, gesture, 1-Math.exp(-dt*7.2));
    const lag = mane-gesture;
    const weights = out.weights;
    const tremor = animating ? (weights[3]+weights[4]*1.25) * Math.sin(time*46) * 1.05 : 0;

    const [, approval, delight, grumble, shout] = weights;
    const shoulderLift = -3*approval + 8*delight + 5.5*grumble + 7*shout;
    const crossedArmLift = -1.4*approval + 6.5*delight + 3.8*grumble + 4.8*shout;
    const armTension = 3.6*grumble - 5.5*shout - 1.2*approval;
    for (let i=0; i<mesh.points.length; i++) {
      const { head, rim, shoulder, arm } = controls[i];
      const poses = mesh.points[i];
      let x = 0;
      let y = 0;
      for (let j=0; j<poses.length; j++) {
        x += weights[j]*poses[j][0];
        y += weights[j]*poses[j][1];
      }
      if (!reduced) {
        const center = x-mesh.features.centerX;
        const scale = 1 + out.lean*.0026 + breath*(shoulder+arm)*.006;
        x += center*(scale-1) + head*(gesture+tremor) + lag*rim*head*.62;
        x -= arm*armTension*center/200;
        y -= head*(out.lift + breath*2.25 + Math.sin(time*2.9+i*.23)*rim*.85);
        y += head*center*(gesture*.00185+lag*rim*.0016);
        y -= (SIZE-y)*out.lean*.00135 + shoulder*(shoulderLift+breath*3.1) + arm*(crossedArmLift+breath*2);
      }
      const shape = positions[i];
      shape[0] = x;
      shape[1] = y;
    }
    render(positions, out.textureWeights, blink);
    if (reactionPlaying && (reduced || elapsed >= restingPose.time)) {
      reactionPlaying = false;
      onReactionEnd();
    }
  }

  requestAnimationFrame(tick);
  return { play };
}
