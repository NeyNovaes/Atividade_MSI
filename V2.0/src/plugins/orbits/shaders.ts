import { NOISE_GLSL, OUTPUT_GLSL, SHADOW_GLSL, fbmGlsl } from '../../engine';

/**
 * Shaders procedurais dos corpos celestes (V2.1).
 *
 * Nenhuma textura é baixada: superfícies, nuvens, faixas e rachaduras saem de ruído
 * calculado na GPU. Vantagens: zero MB de assets, sem licença de imagens, detalhe
 * infinito ao aproximar a câmera e cada instância com aparência própria (semente).
 * A quantidade de oitavas de ruído vem do perfil de hardware.
 *
 * Tipos de superfície (aBody.x): 0 rochoso, 1 terrestre, 2 gasoso, 3 gelo, 4 lava.
 */
export const SURFACE_CODES = { rocky: 0, terran: 1, gas: 2, ice: 3, lava: 4 } as const;
export type Surface = keyof typeof SURFACE_CODES;

/** Cor da atmosfera por tipo de superfície (usada no disco e no halo). */
const ATMO_GLSL = /* glsl */ `
vec3 atmoColor(float type, vec3 tint) {
  if (type < 0.5) return vec3(0.95, 0.58, 0.38);
  if (type < 1.5) return vec3(0.30, 0.56, 1.00);
  if (type < 2.5) return mix(tint, vec3(0.90, 0.85, 0.75), 0.5);
  if (type < 3.5) return vec3(0.55, 0.80, 1.00);
  return vec3(1.00, 0.42, 0.12);
}
`;

/** Densidade do anel em função do raio (em raios do corpo). Mesma função no anel e na sombra dele. */
const RING_GLSL = /* glsl */ `
float ringDensity(float r, float inner, float outer, float seed) {
  if (r < inner || r > outer) return 0.0;
  float x = (r - inner) / (outer - inner);
  float bands = 0.55 + 0.22 * sin(x * 70.0 + seed * 3.0) + 0.25 * snoise(vec3(x * 45.0, seed, 0.0));
  float mainGap = smoothstep(0.012, 0.032, abs(x - 0.64));
  float thinGap = 1.0 - 0.6 * (1.0 - smoothstep(0.0, 0.012, abs(x - 0.3)));
  float edge = smoothstep(0.0, 0.05, x) * smoothstep(1.0, 0.92, x);
  return clamp(bands, 0.0, 1.0) * mainGap * thinGap * edge * 0.92;
}
`;

const TILT_GLSL = /* glsl */ `
mat3 tiltZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
`;

// ---------------------------------------------------------------------------
// Planetas (lote instanciado)
// ---------------------------------------------------------------------------
export const planetVertex = /* glsl */ `
attribute vec4 aBody;   // tipo, semente, atmosfera, inclinação do eixo (rad)
attribute vec4 aExtra;  // anel interno, anel externo (em raios do corpo; 0 = sem anel), nuvens, -
varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vCenter;
varying float vRadius;
varying vec4 vBody;
varying vec4 vExtra;
varying vec3 vTint;
varying vec3 vAxis;
varying vec3 vRotX;
varying vec3 vRotY;
varying vec3 vRotZ;
${TILT_GLSL}
void main() {
  vec3 center = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  mat3 rs = mat3(instanceMatrix);          // rotação diária × escala
  float radius = length(rs[0]);
  mat3 T = tiltZ(aBody.w);                 // inclinação do eixo
  vWorld = center + T * (rs * position);
  vNormal = normalize(T * (rs * normal));
  vObj = position;
  vCenter = center;
  vRadius = radius;
  vBody = aBody;
  vExtra = aExtra;
  vTint = instanceColor;
  vAxis = T * vec3(0.0, 1.0, 0.0);
  // base de rotação objeto → mundo (sem escala), para o relevo calculado no espaço do objeto
  vRotX = T * (rs[0] / radius);
  vRotY = T * (rs[1] / radius);
  vRotZ = T * (rs[2] / radius);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export function planetFragment(octaves: number): string {
  return /* glsl */ `
uniform float uTime;
uniform vec3 uLightColor;
${SHADOW_GLSL}
${NOISE_GLSL}
${fbmGlsl(octaves)}
${ATMO_GLSL}
${RING_GLSL}
varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vCenter;
varying float vRadius;
varying vec4 vBody;
varying vec4 vExtra;
varying vec3 vTint;
varying vec3 vAxis;
varying vec3 vRotX;
varying vec3 vRotY;
varying vec3 vRotZ;

/** Altura suave do relevo (poucas oitavas): sem serrilhado, mesma forma em qualquer distância. */
float bumpHeight(vec3 o, float type, vec3 off) {
  // Parâmetros por tipo e UMA chamada de ruído (cada chamada vira código copiado no HLSL)
  vec3 p = o + off;
  float freq = 2.0, amp = 0.3, ridge = 0.0, bias = 0.0, floorH = -10.0;  // lava
  if (type < 0.5) { freq = 2.2; amp = 0.6; ridge = 0.12; }                // rochoso
  else if (type < 1.5) { freq = 1.4; amp = 1.0; bias = -0.05; floorH = 0.0; } // terrestre: oceano plano
  else if (type < 3.5) { freq = 2.5; ridge = 0.08; }                      // gelo
  return max(fbmLow(p * freq) * amp + bias, floorH) + ridged(p * 4.0) * ridge;
}

/**
 * Normal com relevo por diferenças finitas NO ESPAÇO DO OBJETO.
 * (O bump por derivadas de tela, dFdx/dFdy, gera blocos de 2×2 pixels em ruído de alta frequência.)
 */
vec3 bumpNormal(vec3 o, float type, vec3 off, float strength) {
  vec3 t1 = normalize(cross(o, abs(o.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(o, t1);
  const float e = 0.008;
  float h0 = bumpHeight(o, type, off);
  float h1 = bumpHeight(normalize(o + t1 * e), type, off);
  float h2 = bumpHeight(normalize(o + t2 * e), type, off);
  vec3 n = normalize(o - (t1 * (h1 - h0) + t2 * (h2 - h0)) / e * strength);
  return normalize(mat3(vRotX, vRotY, vRotZ) * n);
}

/** Sombra do anel do próprio corpo sobre a superfície. */
float ringShadow(vec3 P, vec3 L) {
  if (vExtra.y <= 0.0) return 1.0;
  float denom = dot(L, vAxis);
  if (abs(denom) < 1e-4) return 1.0;
  float t = dot(vCenter - P, vAxis) / denom;
  if (t <= 0.0) return 1.0;
  float r = length(P + L * t - vCenter) / vRadius;
  return 1.0 - ringDensity(r, vExtra.x, vExtra.y, vBody.y) * 0.85;
}

vec3 spinY(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x * c - v.z * s, v.y, v.x * s + v.z * c); }

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(uLightPos - vWorld);
  float type = vBody.x;
  float seed = vBody.y;
  vec3 o = normalize(vObj);
  vec3 p = o + vec3(seed * 1.37, seed * 2.11, seed * 0.73);
  float lat = o.y;

  vec3 albedo = vTint;
  float bump = 0.0;
  float specAmt = 0.0;
  float shininess = 32.0;
  vec3 emissive = vec3(0.0);
  float clouds = 0.0;

  if (type < 0.5) {
    // Rochoso (tipo Marte): planícies escuras, terras altas, calotas polares
    float n = fbm(p * 2.2);
    albedo = mix(vTint * 0.32, vTint * 0.85 + 0.04, smoothstep(-0.35, 0.35, n));
    albedo *= 0.85 + 0.3 * fbm(p * 12.0);
    float cap = smoothstep(0.86, 0.9, abs(lat) + n * 0.05);
    albedo = mix(albedo, vec3(0.82, 0.82, 0.85), cap);
    bump = 0.07;
  } else if (type < 1.5) {
    // Terrestre: oceano, continentes, desertos, montanhas, gelo, cidades e nuvens
    float n = fbm(p * 1.4);
    float sea = 0.05;
    float land = smoothstep(sea - 0.008, sea + 0.008, n);
    float e = max(n - sea, 0.0); // altitude
    vec3 ocean = mix(vec3(0.010, 0.055, 0.140), vec3(0.002, 0.014, 0.050), smoothstep(0.0, 0.35, sea - n));
    float dry = smoothstep(-0.1, 0.4, fbm(p * 3.0 + 4.0)) * (1.0 - smoothstep(0.3, 0.6, abs(lat)));
    vec3 ground = mix(vec3(0.040, 0.100, 0.030), vec3(0.40, 0.30, 0.17), dry);
    ground = mix(ground, vec3(0.20, 0.18, 0.16), smoothstep(0.18, 0.35, e));
    ground *= 0.85 + 0.3 * fbm(p * 18.0);
    albedo = mix(ocean, ground, land);
    float ice = smoothstep(0.76, 0.82, abs(lat) + n * 0.12);
    albedo = mix(albedo, vec3(0.80, 0.84, 0.88), ice);
    bump = 0.12;
    specAmt = (1.0 - land) * (1.0 - ice) * 0.9;
    shininess = 120.0;
    float city = smoothstep(0.5, 0.85, snoise(p * 38.0)) * smoothstep(0.1, 0.5, fbm(p * 6.0 + 9.0));
    emissive = vec3(1.0, 0.6, 0.25) * city * land * (1.0 - ice) * (1.0 - dry) * 1.4;
    // nuvens: giram mais rápido que a superfície e se deformam com o tempo
    vec3 q = spinY(o, uTime * 0.012);
    float warp = fbm(q * 2.0 + seed + uTime * 0.004);
    clouds = smoothstep(0.02, 0.5, fbm(q * vec3(3.0, 6.0, 3.0) + warp * 1.6 + seed * 3.0)) * vExtra.z;
  } else if (type < 2.5) {
    // Gigante gasoso: faixas com rotação diferencial e uma grande tempestade
    vec3 q = spinY(o, uTime * 0.02 * (1.0 + 0.6 * sin(lat * 9.0)));
    float turb = fbm(q * vec3(2.0, 9.0, 2.0) + seed);
    float bands = sin((lat + turb * 0.06) * 22.0 + seed * 5.0) * 0.5 + 0.5;
    float fine = fbm(vec3(q.x * 3.0, lat * 40.0, q.z * 3.0) + seed) * 0.5 + 0.5;
    albedo = mix(vTint * 0.5, mix(vTint, vec3(0.85, 0.78, 0.62), 0.55), bands);
    albedo *= 0.78 + 0.44 * fine;
    vec3 d = (o - normalize(vec3(0.8, -0.38, 0.45))) * vec3(1.0, 1.9, 1.0);
    float storm = smoothstep(0.22, 0.05, length(d) + turb * 0.05);
    albedo = mix(albedo, vec3(0.62, 0.26, 0.13), storm * 0.8);
    specAmt = 0.03;
  } else if (type < 3.5) {
    // Gelo (tipo Europa): crosta clara cortada por rachaduras avermelhadas
    float n = fbm(p * 2.5);
    float cracks = smoothstep(0.93, 0.995, ridged(p * 4.0 + n)) + smoothstep(0.95, 0.998, ridged(p * 9.0 - n)) * 0.6;
    albedo = mix(vec3(0.70, 0.80, 0.86), vTint, 0.25) * (0.85 + 0.2 * n);
    albedo = mix(albedo, vec3(0.36, 0.20, 0.12), clamp(cracks, 0.0, 1.0) * 0.8);
    bump = 0.06;
    specAmt = 0.45;
    shininess = 60.0;
  } else {
    // Lava: crosta escura com rachaduras incandescentes (emissão HDR → bloom)
    float n = fbm(p * 2.0 + vec3(0.0, uTime * 0.01, 0.0));
    float glow = smoothstep(0.9, 0.99, ridged(p * 3.0 + n * 1.5));
    albedo = vec3(0.045, 0.035, 0.03) * (0.7 + 0.6 * fbm(p * 10.0));
    float pulse = 0.85 + 0.15 * sin(uTime * 1.3 + seed * 10.0);
    emissive = mix(vec3(1.2, 0.1, 0.0), vec3(4.0, 1.3, 0.2), glow) * glow * pulse;
    bump = 0.1;
  }

  vec3 seedOff = vec3(seed * 1.37, seed * 2.11, seed * 0.73);
  vec3 Nb = bump > 0.0 ? bumpNormal(o, type, seedOff, bump) : N;

  float shadow = 1.0;
#ifdef USE_ECLIPSES
  shadow = lightVisibility(vWorld, vCenter) * ringShadow(vWorld, L);
#endif
  float ndlGeo = dot(N, L);
  float ndl = max(dot(Nb, L), 0.0) * smoothstep(-0.05, 0.1, ndlGeo);
  vec3 sun = uLightColor * shadow;
  vec3 col = albedo * sun * ndl;

  // Reflexo especular do Sol (oceanos e gelo)
  vec3 H = normalize(L + V);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
  float norm = (shininess + 8.0) / 25.13;
  col += sun * specAmt * (0.25 + fres) * norm * pow(max(dot(Nb, H), 0.0), shininess) * smoothstep(0.0, 0.1, ndlGeo);

  if (clouds > 0.0) {
    vec3 cloudCol = vec3(0.92) * sun * smoothstep(-0.08, 0.3, ndlGeo) * (0.2 + 0.8 * max(ndlGeo, 0.0));
    col = mix(col, cloudCol, clouds);
    emissive *= 1.0 - clouds;
  }

  // Luz ambiente mínima: o lado noturno fica quase preto, como no espaço
  col += albedo * 0.004;

  // Cidades só aparecem no escuro; lava brilha sempre
  float night = 1.0 - smoothstep(-0.15, 0.05, ndlGeo);
  col += type > 0.5 && type < 1.5 ? emissive * night : emissive;

  // Atmosfera vista sobre o disco: borda azulada do lado iluminado
  float atmo = vBody.z;
  if (atmo > 0.0) {
    float rim = pow(1.0 - max(dot(N, V), 0.0), 2.5);
    float lit = smoothstep(-0.25, 0.4, ndlGeo);
    vec3 ac = atmoColor(type, vTint);
    col += ac * uLightColor * (rim * 0.9 + 0.04) * lit * atmo;
  }

  gl_FragColor = vec4(col, 1.0);
  ${OUTPUT_GLSL}
}
`;
}

// ---------------------------------------------------------------------------
// Halo de atmosfera (overlay aditivo do lote de planetas)
// ---------------------------------------------------------------------------
export const atmosphereVertex = /* glsl */ `
attribute vec4 aBody;
uniform float uThickness;
varying vec3 vWorld;
varying vec3 vCenter;
varying float vRadius;
varying vec4 vBody;
varying vec3 vTint;
void main() {
  vBody = aBody;
  if (aBody.z <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } // sem atmosfera: descarta
  vec3 center = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  float radius = length(instanceMatrix[0].xyz);
  vCenter = center;
  vRadius = radius;
  vTint = instanceColor;
  vWorld = center + normalize(position) * radius * (1.0 + uThickness);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const atmosphereFragment = /* glsl */ `
uniform vec3 uLightColor;
uniform vec3 uLightPos;
uniform float uThickness;
varying vec3 vWorld;
varying vec3 vCenter;
varying float vRadius;
varying vec4 vBody;
varying vec3 vTint;
${ATMO_GLSL}
void main() {
  // Parâmetro de impacto do raio de visão (em raios do corpo): quanto de ar o olhar atravessa
  vec3 dir = normalize(vWorld - cameraPosition);
  vec3 oc = vCenter - cameraPosition;
  float t = dot(oc, dir);
  float b = length(oc - dir * t) / vRadius;
  float ra = 1.0 + uThickness;
  if (b < 1.0 || b > ra) discard;
  float chord = sqrt(max(ra * ra - b * b, 0.0)) / sqrt(ra * ra - 1.0);
  float density = chord * chord * chord;
  vec3 M = cameraPosition + dir * t;
  vec3 n = normalize(M - vCenter);
  vec3 L = normalize(uLightPos - M);
  float nl = dot(n, L);
  float lit = smoothstep(-0.3, 0.35, nl);
  float forward = pow(max(dot(dir, L), 0.0), 6.0) * 1.5;       // contraluz: brilho mais forte
  float sunset = smoothstep(0.4, -0.05, nl) * lit;               // terminador avermelhado
  vec3 col = mix(atmoColor(vBody.x, vTint), vec3(1.0, 0.45, 0.2), sunset * 0.35);
  col *= uLightColor * density * lit * vBody.z * (0.35 + forward * 0.6);
  gl_FragColor = vec4(col, 1.0);
  ${OUTPUT_GLSL}
}
`;

// ---------------------------------------------------------------------------
// Rochas: icosaedro deformado por ruído NO VERTEX SHADER (cada instância tem forma própria)
// ---------------------------------------------------------------------------
export const rockVertex = /* glsl */ `
attribute vec2 aRock;   // semente, alongamento
varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vTint;
varying float vSeed;
${NOISE_GLSL}
${fbmGlsl(3)}
float shape(vec3 d, float s) { return fbmLow(d * 1.2 + s) * 0.3 + snoise(d * 3.3 - s) * 0.07; }
vec3 surf(vec3 d, float s) { return d * (1.0 + shape(d, s)); }
mat3 axisAngle(vec3 a, float g) {
  float c = cos(g), s = sin(g), k = 1.0 - c;
  return mat3(c + a.x * a.x * k, a.y * a.x * k + a.z * s, a.z * a.x * k - a.y * s,
              a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.z * a.y * k + a.x * s,
              a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k);
}
void main() {
  float s = aRock.x;
  vec3 d = normalize(position);
  // normal da superfície deformada por diferenças finitas
  vec3 t1 = normalize(cross(d, abs(d.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(d, t1);
  vec3 p0 = surf(d, s);
  vec3 p1 = surf(normalize(d + t1 * 0.04), s);
  vec3 p2 = surf(normalize(d + t2 * 0.04), s);
  vec3 n = normalize(cross(p1 - p0, p2 - p0));
  if (dot(n, d) < 0.0) n = -n;
  vec3 stretch = vec3(1.0 + aRock.y, 1.0 - aRock.y * 0.4, 1.0);
  vec3 lp = p0 * stretch;
  n = normalize(n / stretch);
  mat3 R = axisAngle(normalize(vec3(sin(s * 3.1), cos(s * 1.7), sin(s * 2.3)) + 1e-3), s * 6.2831);
  lp = R * lp;
  n = R * n;
  mat3 rs = mat3(instanceMatrix);
  vObj = p0;
  vWorld = (modelMatrix * vec4(instanceMatrix[3].xyz + rs * lp, 1.0)).xyz;
  vNormal = normalize(rs * n);
  vTint = instanceColor;
  vSeed = s;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export function rockFragment(octaves: number): string {
  return /* glsl */ `
uniform vec3 uLightColor;
${SHADOW_GLSL}
${NOISE_GLSL}
${fbmGlsl(Math.min(octaves, 5))}
varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vTint;
varying float vSeed;
void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uLightPos - vWorld);
  // Rochas são pequenas na tela: ruído de baixa frequência e sem relevo por pixel
  // (relevo por derivadas de tela gera blocos de 2×2 pixels). A forma vem do vertex shader.
  vec3 q = vObj * 2.5 + vSeed * 5.0;
  float n = fbmLow(q);
  float spots = smoothstep(0.55, 0.85, ridged(q * 1.3));
  vec3 Nb = N;
  vec3 albedo = vTint * (0.6 + 0.4 * (n * 0.5 + 0.5)) * (1.0 - spots * 0.3);
  float shadow = 1.0;
#ifdef USE_ECLIPSES
  shadow = lightVisibility(vWorld, vec3(1e9));
#endif
  float ndl = max(dot(Nb, L), 0.0) * smoothstep(-0.1, 0.1, dot(N, L));
  vec3 col = albedo * uLightColor * ndl * shadow + albedo * 0.004;
  gl_FragColor = vec4(col, 1.0);
  ${OUTPUT_GLSL}
}
`;
}

// ---------------------------------------------------------------------------
// Estrela: granulação animada, manchas e escurecimento de limbo (HDR)
// ---------------------------------------------------------------------------
export const starVertex = /* glsl */ `
varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vTint;
void main() {
  mat3 rs = mat3(instanceMatrix);
  vWorld = (modelMatrix * vec4(instanceMatrix[3].xyz + rs * position, 1.0)).xyz;
  vNormal = normalize(rs * normal);
  vObj = position;
  vTint = instanceColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export function starFragment(octaves: number): string {
  return /* glsl */ `
uniform float uTime;
uniform float uIntensity;
${NOISE_GLSL}
${fbmGlsl(Math.min(octaves, 5))}
varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vTint;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  float mu = max(dot(N, V), 0.0);
  vec3 o = normalize(vObj);
  float cells = fbm(o * 6.0 + vec3(0.0, uTime * 0.03, 0.0));
  float gran = snoise(o * 45.0 + uTime * 0.12) * 0.5 + 0.5;
  float spots = smoothstep(0.6, 0.78, snoise(o * 2.5 + 11.0)) * (1.0 - smoothstep(0.5, 0.7, abs(o.y)));
  vec3 base = mix(vec3(1.0, 0.84, 0.6), vTint, 0.3);
  float limb = 0.3 + 0.7 * pow(mu, 0.5);
  float I = uIntensity * limb * (0.82 + 0.22 * cells + 0.14 * gran) * (1.0 - spots * 0.7);
  vec3 col = base * I * mix(vec3(1.0, 0.5, 0.25), vec3(1.0), smoothstep(0.0, 0.55, mu));
  gl_FragColor = vec4(col, 1.0);
  ${OUTPUT_GLSL}
}
`;
}

// ---------------------------------------------------------------------------
// Coroa estelar (overlay aditivo do lote de estrelas)
// ---------------------------------------------------------------------------
export const coronaVertex = /* glsl */ `
uniform float uScale;
varying vec3 vWorld;
varying vec3 vCenter;
varying float vRadius;
varying vec3 vTint;
void main() {
  vec3 center = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  float radius = length(instanceMatrix[0].xyz);
  vCenter = center;
  vRadius = radius;
  vTint = instanceColor;
  vWorld = center + normalize(position) * radius * uScale;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const coronaFragment = /* glsl */ `
uniform float uScale;
uniform float uTime;
uniform float uIntensity;
${NOISE_GLSL}
varying vec3 vWorld;
varying vec3 vCenter;
varying float vRadius;
varying vec3 vTint;
void main() {
  vec3 dir = normalize(vWorld - cameraPosition);
  vec3 oc = vCenter - cameraPosition;
  float t = dot(oc, dir);
  vec3 off = oc - dir * t;
  float x = length(off) / vRadius;          // distância ao centro, em raios da estrela
  if (x < 1.0) discard;                     // atrás do disco
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float ang = atan(dot(off, up), dot(off, right));
  float rays = 0.6 + 0.4 * snoise(vec3(cos(ang) * 3.0, sin(ang) * 3.0, x * 0.35 - uTime * 0.05));
  float inner = exp(-(x - 1.0) * 9.0);
  float outer = pow(1.0 / x, 3.0) * rays * 0.6;
  float fade = 1.0 - smoothstep(uScale * 0.55, uScale, x);
  vec3 base = mix(vec3(1.0, 0.76, 0.48), vTint, 0.3);
  gl_FragColor = vec4(base * (inner * 2.2 + outer) * uIntensity * fade, 1.0);
  ${OUTPUT_GLSL}
}
`;

// ---------------------------------------------------------------------------
// Anéis: faixas procedurais, divisões e sombra do corpo
// ---------------------------------------------------------------------------
export const ringVertex = /* glsl */ `
varying vec3 vWorld;
varying vec2 vLocal;
void main() {
  vLocal = position.xz;                       // em raios do corpo
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const ringFragment = /* glsl */ `
uniform vec3 uCenter;
uniform float uRadius;
uniform float uInner;
uniform float uOuter;
uniform float uSeed;
uniform vec3 uTint;
uniform vec3 uLightColor;
${SHADOW_GLSL}
${NOISE_GLSL}
${RING_GLSL}
varying vec3 vWorld;
varying vec2 vLocal;
void main() {
  float r = length(vLocal);
  float d = ringDensity(r, uInner, uOuter, uSeed);
  if (d < 0.01) discard;
  vec3 L = normalize(uLightPos - vWorld);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 oc = uCenter - vWorld;
  float t = dot(oc, L);
  float shadow = t > 0.0 ? smoothstep(uRadius * 0.97, uRadius * 1.03, length(oc - L * t)) : 1.0;
  float back = pow(max(dot(-V, L), 0.0), 4.0);   // luz atravessando o anel
  float grain = 0.75 + 0.25 * snoise(vec3(r * 30.0, uSeed, 1.0));
  vec3 col = uTint * grain * uLightColor * shadow * (0.5 + 0.9 * back);
  gl_FragColor = vec4(col, d);
  ${OUTPUT_GLSL}
}
`;
