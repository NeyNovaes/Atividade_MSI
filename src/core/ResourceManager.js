/**
 * Cache central de recursos de GPU (geometrias e materiais).
 *
 * Padrão aplicado: Flyweight — N entidades iguais apontam para a MESMA
 * geometria e o MESMO material, em vez de cada uma criar os seus.
 *
 * O que isso resolve: código duplicado de criação de recursos, consumo de
 * memória de vídeo e custo de envio de dados para a GPU.
 * O que isso NÃO resolve: draw calls. Cada Mesh continua gerando uma chamada
 * de desenho; para reduzi-las seria preciso THREE.InstancedMesh.
 */
export class ResourceManager {
  constructor() {
    this.geometries = new Map();
    this.materials = new Map();
  }

  getGeometry(key, factoryFn) {
    return this._getOrCreate(this.geometries, key, factoryFn);
  }

  getMaterial(key, factoryFn) {
    return this._getOrCreate(this.materials, key, factoryFn);
  }

  _getOrCreate(cache, key, factoryFn) {
    if (!cache.has(key)) {
      const resource = factoryFn();
      if (!resource) {
        throw new Error(`A fábrica do recurso "${key}" não retornou nenhum objeto.`);
      }
      cache.set(key, resource);
    }
    return cache.get(key);
  }

  /** Quantidade de recursos únicos em cache (usado em métricas e testes). */
  get stats() {
    return { geometries: this.geometries.size, materials: this.materials.size };
  }

  disposeAll() {
    this.geometries.forEach((geo) => geo.dispose());
    this.materials.forEach((mat) => mat.dispose());
    this.geometries.clear();
    this.materials.clear();
  }
}
