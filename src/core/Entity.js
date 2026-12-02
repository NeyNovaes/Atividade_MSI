/**
 * Contrato base para qualquer objeto educacional gerenciado pelo motor.
 * Isola o estado e o comportamento da infraestrutura de renderização.
 *
 * Padrão aplicado: Template Method — o motor chama os "ganchos" abaixo
 * em momentos fixos do ciclo de vida; cada tipo concreto só preenche os ganchos.
 */
export class Entity {
  constructor(id, name = 'Entidade 3D') {
    if (!id) throw new Error('Toda entidade requer um identificador único.');
    this.id = id;
    this.name = name;
    this.object3D = null;
    this.active = true;
    /**
     * true  -> geometria/material são exclusivos desta entidade e serão
     *          liberados (dispose) pelo motor na remoção.
     * false -> recursos vêm do ResourceManager (compartilhados) e NÃO podem
     *          ser liberados individualmente.
     */
    this.ownsExclusiveResources = false;
    this.metadata = {};
  }

  /**
   * Chamado uma vez quando a entidade é registrada no motor.
   * Deve criar this.object3D.
   * @param {import('./ResourceManager.js').ResourceManager} resources
   */
  onAttach(resources) {
    throw new Error(`Entidade "${this.name}" deve implementar onAttach(resources).`);
  }

  /**
   * Ciclo de atualização lógica, independente da taxa de quadros.
   * @param {number} deltaTime Tempo decorrido desde o último quadro (s)
   * @param {number} elapsedTime Tempo total decorrido (s)
   */
  update(deltaTime, elapsedTime) {}

  /**
   * Executado quando o usuário clica na entidade (raycasting).
   * @returns {string} Mensagem pedagógica para a interface
   */
  onInteract() {
    return `${this.name} inspecionada.`;
  }

  /** Gancho de limpeza chamado antes da remoção definitiva da cena. */
  onDetach() {}
}
