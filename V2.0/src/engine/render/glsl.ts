/**
 * Biblioteca de trechos GLSL compartilhados pelos shaders dos plugins.
 *
 * Fica no motor porque é genérica (ruído, relevo, sombra analítica de esferas):
 * nenhum trecho conhece um tipo concreto de entidade.
 * Uso: concatenar as strings no início do shader, antes de `main()`.
 */

/**
 * Ruído simplex 3D. Autores: Ian McEwan, Ashima Arts / Stefan Gustavson.
 * Licença MIT (https://github.com/ashima/webgl-noise). Saída em [-1, 1].
 */
export const NOISE_GLSL = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
            i.z + vec4(0.0, i1.z, i2.z, 1.0))
          + i.y + vec4(0.0, i1.y, i2.y, 1.0))
          + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 105.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
`;

/**
 * Ruído fractal (fBm). A quantidade de oitavas vem do uniform `uNoiseOctaves`
 * (perfil de hardware: 3 no mínimo, 6 no alto), limitada a `maxOctaves`.
 *
 * Por que uniform e não constante: no Windows o ANGLE traduz GLSL para HLSL, e o
 * compilador HLSL desenrola laços de tamanho constante, copiando o ruído inteiro em
 * cada oitava de cada chamada. Medido aqui: 21 s para compilar os shaders na primeira
 * visita. Com o limite em uniform o laço continua laço e o código fica várias vezes menor.
 */
export function fbmGlsl(maxOctaves: number): string {
  return /* glsl */ `
uniform int uNoiseOctaves;
float fbm(vec3 p) {
  float sum = 0.0, amp = 0.5, norm = 0.0;
  int octaves = min(uNoiseOctaves, ${Math.max(1, Math.round(maxOctaves))});
  for (int i = 0; i < octaves; i++) {
    sum += amp * snoise(p);
    norm += amp;
    p = p * 2.03 + vec3(1.7, -3.1, 2.3);
    amp *= 0.5;
  }
  return sum / norm;
}
/** fBm de poucas oitavas, fixo: para o vertex shader. */
float fbmLow(vec3 p) {
  return (snoise(p) * 0.5 + snoise(p * 2.03 + 1.7) * 0.25 + snoise(p * 4.1 - 2.9) * 0.125) / 0.875;
}
/** Ruído "em cristas": linhas finas e contínuas (rachaduras, montanhas). */
float ridged(vec3 p) { return 1.0 - abs(snoise(p)); }
`;
}

/**
 * Relevo sem textura: perturba a normal a partir de uma altura procedural,
 * usando as derivadas de tela (método de Mikkelsen, o mesmo do bump map do Three.js).
 */
export const BUMP_GLSL = /* glsl */ `
vec3 perturbNormal(vec3 pos, vec3 n, float h, float strength) {
  vec3 dpdx = dFdx(pos);
  vec3 dpdy = dFdy(pos);
  float dhdx = dFdx(h) * strength;
  float dhdy = dFdy(h) * strength;
  vec3 r1 = cross(dpdy, n);
  vec3 r2 = cross(n, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
  return normalize(abs(det) * n - grad);
}
`;

/** Quantidade máxima de esferas que projetam sombra analítica. */
export const MAX_OCCLUDERS = 8;

/**
 * Sombra analítica de esferas sobre qualquer ponto (eclipses), com penumbra
 * proporcional ao tamanho aparente da fonte de luz. Custo: O(MAX_OCCLUDERS) por pixel,
 * sem shadow map e sem passe extra.
 *
 * Uniforms esperados: uLightPos, uLightRadius, uOccluders[], uOccluderCount.
 */
export const SHADOW_GLSL = /* glsl */ `
#define MAX_OCCLUDERS ${MAX_OCCLUDERS}
uniform vec3 uLightPos;
uniform float uLightRadius;
uniform vec4 uOccluders[MAX_OCCLUDERS];
uniform int uOccluderCount;

float sphereVisibility(vec3 P, vec3 L, float distL, vec4 occ) {
  vec3 toO = occ.xyz - P;
  float t = dot(toO, L);
  if (t <= 0.0 || t >= distL) return 1.0;
  float sep = length(toO - L * t) / t;          // separação angular
  float rO = occ.w / t;                          // raio angular da esfera
  float rL = max(uLightRadius / distL, 1e-4);    // raio angular da luz
  float cover = clamp((rO + rL - sep) / (2.0 * min(rO, rL)), 0.0, 1.0);
  float maxCover = min(1.0, (rO * rO) / (rL * rL)); // esfera menor que a luz: eclipse anular
  return 1.0 - smoothstep(0.0, 1.0, cover) * maxCover;
}

/** Visibilidade da luz em P, ignorando a esfera centrada em selfCenter. */
float lightVisibility(vec3 P, vec3 selfCenter) {
  vec3 toL = uLightPos - P;
  float distL = length(toL);
  vec3 L = toL / distL;
  float v = 1.0;
  for (int i = 0; i < MAX_OCCLUDERS; i++) {
    if (i >= uOccluderCount) break;
    vec4 occ = uOccluders[i];
    if (distance(occ.xyz, selfCenter) < 1e-3) continue;
    v *= sphereVisibility(P, L, distL, occ);
  }
  return v;
}
`;

/** Fechamento padrão de fragment shader: tone mapping e espaço de cor do renderer. */
export const OUTPUT_GLSL = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
