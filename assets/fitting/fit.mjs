import {FilesetResolver, ImageSegmenter, PoseLandmarker} from "./vision/vision_bundle.mjs";

const asset = path => new URL("./vision/" + path, import.meta.url).href;
let modelsPromise;
async function loadModels() {
  const files = await FilesetResolver.forVisionTasks(asset("wasm"));
  const pose = await PoseLandmarker.createFromOptions(files, {
    baseOptions: {modelAssetPath: asset("pose.task"), delegate: "CPU"},
    runningMode: "IMAGE", numPoses: 1, minPoseDetectionConfidence: 0.35
  });
  try {
    const segmenter = await ImageSegmenter.createFromOptions(files, {
      baseOptions: {modelAssetPath: asset("clothes.tflite"), delegate: "CPU"},
      runningMode: "IMAGE", outputCategoryMask: true, outputConfidenceMasks: true
    });
    return {pose, segmenter};
  } catch (error) {
    pose.close();
    throw error;
  }
}

function surface(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas.getContext("2d", {willReadFrequently: true});
}

async function analyse(input, models) {
  const image = new Image();
  const fromBlob = input instanceof Blob;
  image.src = fromBlob ? URL.createObjectURL(input) : input;
  try {
    await image.decode();
    const scale = Math.min(1, (fromBlob ? 1296 : 850) / Math.max(image.width, image.height));
    const w = Math.max(1, Math.round(image.width * scale));
    const h = Math.max(1, Math.round(image.height * scale));
    const ctx = surface(w, h);
    ctx.drawImage(image, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h);
    // Catalogue cutouts have transparent margins. Feed the models an opaque background.
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, w, h);
    const landmarks = models.pose.detect(ctx.canvas).landmarks[0];
    const points = landmarks?.map(p => ({x: p.x * w, y: p.y * h, visibility: p.visibility}));
    const labels = new Uint8Array(w * h);
    const clothing = fromBlob ? new Uint8Array(w * h) : null;
    models.segmenter.segment(ctx.canvas, result => {
      const mask = result.categoryMask;
      const data = mask.getAsUint8Array();
      const fabric = clothing ? result.confidenceMasks[4].getAsFloat32Array() : null;
      for (let y = 0; y < h; y++) {
        const row = Math.floor(y * mask.height / h) * mask.width;
        for (let x = 0; x < w; x++) {
          const index = row + Math.floor(x * mask.width / w);
          labels[y*w+x] = data[index];
          if (clothing) clothing[y*w+x] = Math.round(255 * fabric[index]);
        }
      }
    });
    return {ctx, pixels, labels, clothing, points, w, h};
  } finally {
    if (fromBlob) URL.revokeObjectURL(image.src);
  }
}

const middle = (a, b) => (a + b) / 2;
const distance = (a, b) => Math.hypot(a.x-b.x, a.y-b.y);
const clamp = (x, low, high) => Math.max(low, Math.min(high, x));

function targetPose(frame, kind) {
  const p = frame.points;
  if (!p || Math.min(p[11].visibility, p[12].visibility) < 0.4 || distance(p[11],p[12]) < 12) {
    throw new Error("Use a front-facing photo with both shoulders and your torso in the frame.");
  }
  if (kind !== "tops" && (Math.max(p[25].visibility,p[26].visibility) < 0.4 ||
      Math.min(p[25].y,p[26].y) > frame.h * 1.04)) {
    throw new Error("For this piece, use a full-length photo with your hips and knees visible.");
  }
  return p;
}

function flatLayPose(bounds) {
  const {left, right, top, bottom, kind} = bounds;
  // Build equivalent front-view anchors for pieces photographed on their own.
  const pose = [];
  const fullHeight = bottom - top;
  const width = right - left;
  const hipY = kind === "bottoms" ? top + fullHeight*.10 : top + fullHeight*(kind === "tops" ? .90 : .43);
  const shoulderY = kind === "bottoms" ? hipY - fullHeight*.5 : top + fullHeight*.10;
  const ankleY = kind === "tops" ? hipY + fullHeight : bottom;
  function pair(leftIndex, fraction, y) {
    for (let side = 0; side < 2; side++) pose[leftIndex+side] = {
      x: middle(left,right) + (side ? -1 : 1) * width*fraction, y, visibility: 1
    };
  }
  pair(11,.31,shoulderY); pair(13,.40,middle(shoulderY,hipY)); pair(15,.46,hipY);
  pair(23,.23,hipY); pair(25,.23,middle(hipY,ankleY)); pair(27,.23,ankleY);
  return pose;
}

// Mannequin shots have no reliable body landmarks. These outlines follow the
// catalogue thumbnails in reference-pixel coordinates and retain their alpha.
const mannequinOutlines = {
  6274: {width:360, height:480, path:[
    [48,104],[57,84],[70,68],[100,58],[104,52],[105,42],[116,32],[131,28],
    [141,36],[138,44],[160,52],[180,43],[198,32],[214,24],[225,23],[238,37],
    [251,41],[251,50],[273,51],[292,58],[305,71],[313,87],[318,118],
    [320,169],[324,208],[327,245],[329,282],[329,317],[331,345],[325,362],
    [323,376],[324,395],[292,393],[289,379],[288,363],[283,351],[280,313],
    [277,291],[272,263],[269,251],[271,284],[268,316],[269,347],[267,364],
    [252,371],[223,375],[163,377],[111,374],[85,370],[84,361],[65,362],
    [64,351],[60,339],[61,317],[59,293],[58,268],[56,252],[54,240],[48,228],
    [51,216],[45,195],[39,177],[37,161],[38,142],[41,123]
  ]},
  6650: {width:265,height:329, path:[[56,5],[210,5],[256,57],[243,195],[222,273],[201,267],[199,250],[194,273],[178,290],[148,299],[123,298],[99,291],[83,279],[79,257],[58,260],[21,178],[16,65]]},
  1069: {width:181,height:405, path:[[44,22],[62,25],[92,29],[113,24],[142,22],[170,159],[168,221],[147,218],[137,132],[140,215],[134,222],[50,226],[47,220],[51,135],[33,224],[15,223],[14,191],[27,66]]}
};

function isolate(frame, kind, id) {
  const alpha = new Uint8Array(frame.w*frame.h);
  let left=frame.w, right=0, top=frame.h, bottom=0, count=0;
  const p = frame.points;
  const outline = mannequinOutlines[id];
  let manualMask;
  if (outline) {
    const ctx=surface(frame.w,frame.h);
    ctx.scale(frame.w/outline.width,frame.h/outline.height);
    ctx.beginPath();
    outline.path.forEach(([x,y],i)=> i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
    ctx.closePath();
    ctx.fill();
    manualMask=ctx.getImageData(0,0,frame.w,frame.h).data;
  }
  const posed = !outline && p && p[11].visibility > .38 && p[12].visibility > .38;
  let low=0, high=frame.h;
  if (posed) {
    const shoulderY = middle(p[11].y,p[12].y);
    const hipY = middle(p[23].y,p[24].y);
    const torso = Math.max(12,hipY-shoulderY);
    low = kind === "bottoms" ? hipY - torso*.18 : shoulderY - torso*.38;
    high = kind === "tops" ? hipY + torso*.20 : middle(p[27].y,p[28].y) + torso*.10;
  }
  const rgba = frame.pixels.data;
  for (let y = Math.max(0, Math.floor(low)); y < Math.min(frame.h, high); y++) {
    for (let x=0;x<frame.w;x++) {
      const i=y*frame.w+x;
      if ((manualMask ? !manualMask[4*i+3] : frame.labels[i] !== 4) || rgba[i*4+3] < 30) continue;
      // The white sweatshirt hangs over the red joggers in this product shot.
      if (id === "77" && rgba[4*i] < Math.max(rgba[4*i+1],rgba[4*i+2])*1.35) continue;
      alpha[i]=rgba[i*4+3]; count++;
      left=Math.min(left,x); right=Math.max(right,x);
      top=Math.min(top,y); bottom=Math.max(bottom,y);
    }
  }
  if (count < frame.w*frame.h*.007 || right-left<10 || bottom-top<12) {
    throw new Error("The clothing outline in this catalogue photo could not be isolated. Choose another piece.");
  }
  // Long hair can hide a strip of a top on the catalogue model. Borrow visible
  // fabric from its opposite panel below the neckline, keeping open necks intact.
  if (posed && kind === "tops") {
    const shoulders = middle(p[11].y,p[12].y);
    const hips = middle(p[23].y,p[24].y);
    const shoulderX = middle(p[11].x,p[12].x);
    const hipX = middle(p[23].x,p[24].x);
    const halfWidth = distance(p[11],p[12]) * .60;
    for (let y=Math.max(top,Math.ceil(shoulders));y<=Math.min(bottom,hips);y++) {
      const t=clamp((y-shoulders)/Math.max(1,hips-shoulders),0,1);
      const center=shoulderX+t*(hipX-shoulderX);
      for (let x=Math.max(left,Math.ceil(center-halfWidth));x<=Math.min(right,center+halfWidth);x++) {
        const i=y*frame.w+x, otherX=Math.round(2*center-x);
        if (frame.labels[i]!==1 || otherX<left || otherX>right) continue;
        const other=y*frame.w+otherX;
        if (frame.labels[other]!==4 || alpha[other]<200) continue;
        rgba.set(rgba.subarray(4*other,4*other+3),4*i);
        alpha[i]=alpha[other];
      }
    }
  }
  const points = posed ? p : flatLayPose({left,right,top,bottom,kind});
  if (id === "6274") {
    // These are garment construction points on the front product photograph,
    // including the sleeve caps. A headless mannequin gives unreliable pose estimates.
    for (const [joint, x, y] of [[11,278,69],[12,78,76],[13,300,218],[14,56,218],
      [15,307,385],[16,73,355],[23,241,321],[24,106,321]]) {
      points[joint] = {x:x*frame.w/360, y:y*frame.h/480, visibility:1};
    }
  }
  return {alpha, points};
}

// Inverse moving-least-squares similarity warp. Each visible joint influences nearby
// fabric more than distant fabric, so shoulders, sleeves and hems move independently.
function localMap(x,y,controls,radius) {
  let total=0, px=0, py=0, qx=0, qy=0;
  const weights=[];
  for (const [p,q] of controls) {
    const d=(p.x-x)**2+(p.y-y)**2+radius;
    const w=1/(d*d);
    weights.push(w);
    total+=w; px+=w*p.x; py+=w*p.y; qx+=w*q.x; qy+=w*q.y;
  }
  px/=total; py/=total; qx/=total; qy/=total;
  let a=0,b=0,norm=0;
  controls.forEach(([p,q],i)=>{
    const dx=p.x-px, dy=p.y-py, sx=q.x-qx, sy=q.y-qy, w=weights[i];
    a+=w*(dx*sx+dy*sy); b+=w*(dx*sy-dy*sx); norm+=w*(dx*dx+dy*dy);
  });
  norm=Math.max(norm,1e-16);
  return [qx+(a*(x-px)-b*(y-py))/norm,qy+(b*(x-px)+a*(y-py))/norm];
}

// A close crop often puts both hips and wrists outside the frame. For hoodies,
// map fabric to the visible shirt silhouette instead of anchoring it to those joints.
const hoodieIds = new Set(["76","78","6274","6645","6650","6656","6683","6694"]);

function portraitHoodie(shopper, garment, cut) {
  const target = shopper.points;
  const source = cut.points;
  const shoulderWidth = Math.abs(target[11].x - target[12].x);
  const scale = Math.abs(source[11].x - source[12].x) / Math.max(1, shoulderWidth);
  const targetCenter = middle(target[11].x, target[12].x);
  const sourceCenter = middle(source[11].x, source[12].x);
  const targetShoulder = middle(target[11].y, target[12].y);
  const sourceShoulder = middle(source[11].y, source[12].y);
  const top = new Int32Array(garment.w).fill(garment.h);
  const bottom = new Int32Array(garment.w).fill(-1);
  let left = garment.w, right = -1;
  for (let x = 0; x < garment.w; x++) {
    for (let y = 0; y < garment.h; y++) {
      if (cut.alpha[y * garment.w + x] < 160) continue;
      top[x] = Math.min(top[x], y);
      bottom[x] = y;
    }
    // Avoid mapping a whole sleeve to a sliver at the outermost seam.
    if (bottom[x] - top[x] > garment.h * .14) {
      left = Math.min(left, x);
      right = x;
    }
  }
  if (left >= right) throw new Error("This garment needs a clearer front view.");

  // Only cloth may contribute texture. Fill short gaps caused by drawstrings,
  // shadows or the catalogue model's hair using the nearest fabric in that row.
  const nearest = new Int32Array(garment.w * garment.h).fill(-1);
  for (let y = 0; y < garment.h; y++) {
    const row = y * garment.w;
    let previous = -1, next = -1;
    for (let x = 0; x < garment.w; x++) {
      if (cut.alpha[row+x] > 128) previous = x;
      nearest[row+x] = previous;
    }
    for (let x = garment.w-1; x >= 0; x--) {
      if (cut.alpha[row+x] > 128) next = x;
      const other = nearest[row+x];
      if (next >= 0 && (other < 0 || next-x < x-other)) nearest[row+x] = next;
    }
  }

  const width = shopper.w, height = shopper.h;
  const shirt = shopper.clothing, original = shopper.pixels.data;
  const texels = garment.pixels.data;
  const output = shopper.ctx.getImageData(0, 0, width, height);
  const searchStart = Math.max(0, Math.floor(targetShoulder - shoulderWidth*.7));
  const offsets = new Float32Array(width).fill(NaN);
  const collarOffsets = [];
  for (let x = 0; x < width; x++) {
    const sx = clamp(sourceCenter + (x-targetCenter)*scale, left, right-.001);
    const ix = Math.floor(sx);
    if (bottom[ix] - top[ix] < 3) continue;
    const predicted = targetShoulder + (top[ix]-sourceShoulder)/scale;
    for (let y = searchStart; y < height-2; y++) {
      const i = y*width+x;
      if (shirt[i] < 128 || shirt[i+width] < 128 || shirt[i+2*width] < 128) continue;
      // A braid or raised hand can hide the neckline. Do not drag the print
      // down to the first uncovered pixel in that column.
      const above = shopper.labels[Math.max(0,y-5)*width+x];
      if (above !== 1 && above !== 5 && Math.abs(y-predicted) < shoulderWidth*.55) {
        offsets[x] = y-predicted;
        if (Math.abs(x-targetCenter) < shoulderWidth*.32) collarOffsets.push(offsets[x]);
      }
      break;
    }
  }
  collarOffsets.sort((a,b)=>a-b);
  const shift = collarOffsets.length ? collarOffsets[Math.floor(collarOffsets.length/2)] : 0;
  const radius = Math.max(4, Math.round(shoulderWidth*.09));
  let painted = 0;
  for (let x = 0; x < width; x++) {
    const sx = clamp(sourceCenter + (x-targetCenter)*scale, left, right-.001);
    const ix = Math.floor(sx);
    if (bottom[ix] - top[ix] < 3) continue;
    let total = 0, weight = 0;
    for (let i=Math.max(0,x-radius); i<=Math.min(width-1,x+radius); i++) {
      if (!Number.isFinite(offsets[i])) continue;
      const w = (1-Math.abs(i-x)/(radius+1))**2;
      total += w*offsets[i];
      weight += w;
    }
    const seamShift = weight ? total/weight : shift;
    const seamY = targetShoulder+(top[ix]-sourceShoulder)/scale+seamShift;
    for (let y = searchStart; y < height; y++) {
      const pixel = y*width+x;
      const probability = shirt[pixel]/255;
      if (probability < .07 || shopper.labels[pixel] === 3) continue;
      // Confine boundary corrections to the shoulder seam. The printed logo
      // and drawstrings keep a single continuous scale across the chest.
      const depth = clamp((y-seamY)/(shoulderWidth*.23),0,1);
      const blend = depth*depth*(3-2*depth);
      const localShift = seamShift*(1-blend)+shift*blend;
      const mappedY = sourceShoulder + (y-targetShoulder-localShift)*scale;
      const firstFabric = top[ix]+1;
      // A raised collar can extend beyond the photographed seam. Reflect a
      // narrow band of fabric there rather than repeating one row of pixels.
      const sy = clamp(firstFabric + Math.abs(mappedY-firstFabric), firstFabric, bottom[ix]-1);
      const iy = Math.floor(sy);
      const mixX = sx-ix, mixY = sy-iy;
      const row0 = iy*garment.w, row1 = row0+garment.w;
      const a = nearest[row0+ix], b = nearest[row0+ix+1];
      const c = nearest[row1+ix], d = nearest[row1+ix+1];
      if (Math.min(a,b,c,d) < 0) continue;

      // Edge-aware matte: compare neighbouring pixels of similar colour.
      // This softens the segmentation boundary without bleeding into hair or skin.
      let confidence = probability;
      if (probability < .97) {
        let sum = probability, weight = 1;
        for (const dy of [-3,0,3]) for (const dx of [-3,0,3]) {
          const neighbor = clamp(y+dy,0,height-1)*width+clamp(x+dx,0,width-1);
          const diff = Math.abs(original[4*pixel]-original[4*neighbor]) +
            Math.abs(original[4*pixel+1]-original[4*neighbor+1]) +
            Math.abs(original[4*pixel+2]-original[4*neighbor+2]);
          const w = 1/(1+(diff/28)**2);
          sum += w*shirt[neighbor]/255;
          weight += w;
        }
        confidence = sum/weight;
      }
      const alpha = clamp((confidence-.18)/.55,0,1);
      if (alpha <= 0) continue;
      for (let k = 0; k < 3; k++) {
        const upper = (1-mixX)*texels[4*(row0+a)+k] + mixX*texels[4*(row0+b)+k];
        const lower = (1-mixX)*texels[4*(row1+c)+k] + mixX*texels[4*(row1+d)+k];
        const color = upper*(1-mixY) + lower*mixY;
        output.data[4*pixel+k] = original[4*pixel+k]*(1-alpha) + color*alpha;
      }
      painted++;
    }
  }
  if (painted < width*height*.015) throw new Error("Use a photo showing your neckline and both shoulders.");
  const out = surface(width,height);
  out.putImageData(output,0,0);
  return out.canvas.toDataURL("image/png");
}

function composite(shopper, garment, cut, kind, id) {
  const pose=targetPose(shopper,kind);
  const croppedTorso = Math.max(pose[23].y,pose[24].y) > shopper.h ||
    distance(pose[11],pose[12]) > shopper.h*.45;
  if (hoodieIds.has(id) && croppedTorso) {
    return portraitHoodie(shopper,garment,cut);
  }
  const indices=kind==="tops" ? [11,12,13,14,15,16,23,24] :
    kind==="bottoms" ? [23,24,25,26,27,28] : [11,12,13,14,23,24,25,26,27,28];
  const controls=indices.filter(i=>[11,12,23,24].includes(i) ||
    (pose[i].visibility>.5 && cut.points[i].visibility>.5)).map(i=>[pose[i],cut.points[i]]);
  const out=surface(shopper.w,shopper.h);
  out.drawImage(shopper.ctx.canvas,0,0);
  const result=out.getImageData(0,0,shopper.w,shopper.h);
  const source=garment.pixels.data;
  const step=8, cols=Math.ceil(shopper.w/step)+1;
  const rows=Math.ceil(shopper.h/step)+1, grid=[];
  const radius=Math.max(2,distance(pose[11],pose[12])*.035)**2;
  for(let y=0;y<rows;y++) for(let x=0;x<cols;x++) grid.push(localMap(x*step,y*step,controls,radius));
  let painted=0;
  for(let y=0;y<shopper.h;y++) for(let x=0;x<shopper.w;x++) {
    const target=y*shopper.w+x;
    if(shopper.labels[target]===1 || shopper.labels[target]===3) continue; // Preserve face and hair.
    const cell=Math.floor(y/step)*cols+Math.floor(x/step), fx=(x%step)/step, fy=(y%step)/step;
    const tl=grid[cell], tr=grid[cell+1], bl=grid[cell+cols], br=grid[cell+cols+1];
    const sx=(1-fy)*(tl[0]+fx*(tr[0]-tl[0]))+fy*(bl[0]+fx*(br[0]-bl[0]));
    const sy=(1-fy)*(tl[1]+fx*(tr[1]-tl[1]))+fy*(bl[1]+fx*(br[1]-bl[1]));
    const ix=Math.floor(sx), iy=Math.floor(sy);
    if(ix<0 || iy<0 || ix>=garment.w-1 || iy>=garment.h-1) continue;
    const base=iy*garment.w+ix, u=sx-ix, v=sy-iy;
    const samples=[base,base+1,base+garment.w,base+garment.w+1];
    const weights=[(1-u)*(1-v),u*(1-v),(1-u)*v,u*v];
    let alpha=0, r=0,g=0,b=0;
    for(let j=0;j<4;j++) {
      const i=samples[j], a=weights[j]*cut.alpha[i]/255;
      alpha+=a;r+=a*source[4*i];g+=a*source[4*i+1];b+=a*source[4*i+2];
    }
    if(alpha<.01) continue;
    const i=4*target;
    result.data[i]=r+(1-alpha)*result.data[i];
    result.data[i+1]=g+(1-alpha)*result.data[i+1];
    result.data[i+2]=b+(1-alpha)*result.data[i+2];
    painted++;
  }
  if(painted<shopper.w*shopper.h*.008) throw new Error("Too little of the garment is visible. Try a photo taken from farther away.");
  out.putImageData(result,0,0);
  return out.canvas.toDataURL("image/jpeg",.92);
}

const shoppers = new WeakMap();
let lastGarment;
export async function fit(photo, url, kind, id) {
  if (!modelsPromise) modelsPromise=loadModels().catch(() => {
    modelsPromise=null;
    throw new Error("The local vision models could not start. Reload the page in a browser with WebGL enabled.");
  });
  const models=await modelsPromise;
  let shopper=shoppers.get(photo);
  if(!shopper) {
    shopper=await analyse(photo,models);
    shoppers.set(photo,shopper);
  }
  targetPose(shopper,kind);
  if(lastGarment?.url!==url || lastGarment.kind!==kind) {
    const frame=await analyse(url,models);
    lastGarment={url,kind,frame,cut:isolate(frame,kind,id)};
  }
  return composite(shopper,lastGarment.frame,lastGarment.cut,kind,id);
}
