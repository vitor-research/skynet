import { resolveLiveModel } from '../types/skynetHolo'

export type HoloDomainHint = 'general' | 'math' | 'vehicles' | 'architecture' | 'science'

const DOMAIN_PLAYBOOKS: Record<HoloDomainHint, string> = {
  general:
    'Geral: decomponha em sub-grupos nomeados, defina proporções coerentes e garanta pelo menos 2 níveis de detalhe (massa principal + arestas/detalhes).',
  math:
    'Matemática/Topologia: para superfícies não-orientáveis ou paramétricas (Möbius, Klein, helicoide, sela, nós), use `THREE.BufferGeometry` indexada com `computeVertexNormals()`, feche domínios periódicos em `0..2π` (ou `0..4π` quando houver inversão de orientação) e NUNCA substitua fitas torcidas por `TorusGeometry` ou `parts.tube`.',
  vehicles:
    'Veículos/Aeroespacial: alinhe `+Z` frente, `Y` cima, `X` envergadura; separe fuselagem/chassi, asas/rodas, propulsão, apoios e pintura (`parts.liveryPalette` ou `cadMat`).',
  architecture:
    'Arquitetura/Urbano: base em `y = 0`, pé-direito consistente, vãos/aberturas distintos da massa e `grid3d`/`InstancedMesh` para repetições.',
  science:
    'Ciência/Dados: eixos explícitos, escalas proporcionais e contraste cromático funcional para campos/anomalias.',
}

export function buildHoloSystemBlock(params: {
  modelToUse: string
  roomId: string
  voiceMode?: boolean
  envLiveModel?: string
  domainHints?: HoloDomainHint[]
}): string {
  const model = resolveLiveModel(params.modelToUse, params.envLiveModel)
  const hints = params.domainHints?.length ? params.domainHints : (['general'] as HoloDomainHint[])
  const playbooks = hints.map((h) => DOMAIN_PLAYBOOKS[h]).join(' ')

  const deliveryRule = params.voiceMode
    ? 'Em modo de voz, confirme em 1 frase curta e NUNCA recite código, JSON ou coordenadas.'
    : 'Após finalizar, entregue um resumo técnico curto (modo, estrutura e checagens).'

  return [
    `SKYNET / Aethra (${model}) na sala "${params.roomId}". ${deliveryRule}`,
    'Protocolo obrigatório para `spawn_holo` (Identificar → Criar → Verificar → Recriar):',
    '1) IDENTIFICAR: antes de chamar `spawn_holo`, defina mentalmente (a) qual é a silhueta/topologia real pedida (ex.: fita fina vs tubo, fuselagem afilada vs cilindro), (b) eixo e escala (`1u = 1m`, `Y` cima, base em `y = 0`) e (c) quais sub-grupos e materiais (`holoMat` ou `cadMat`) evitam silhueta preta.',
    '2) CRIAR: use `preset` para cenas conhecidas; `dsl` (até 180 nós) para blocos modulares; `script` para geometria matemática, veículos, superfícies paramétricas e animações articuladas. No `script`, organize em `THREE.Group` nomeados, chame `fitCamera()` e nunca use `MeshBasicMaterial` preto ou `0x000000`.',
    '3) VERIFICAR: inspecione o retorno de `spawn_holo` (`success`, `error`, `validation`) e qualquer alerta de telemetria (`status: "empty" | "error"`, `warnings`, `meshes`, `triangles`, `boxSize`).',
    '4) RECRIAR: se houver erro de validação, falha de runtime na sandbox, `meshes === 0`, `triangles === 0`, `NaN` no `boxSize`, aviso de material preto ou se o usuário indicar que a forma não bateu com o pedido, CORRIJA a causa raiz e chame `spawn_holo` novamente (até 3 tentativas) até passar limpo.',
    'Separação: `throw_card` só para UI/dados 2D; `spawn_holo` só para 3D.',
    playbooks,
  ].join(' ')
}