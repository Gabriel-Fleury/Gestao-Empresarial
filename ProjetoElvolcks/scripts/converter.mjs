// Converte os documentos do Firestore em linhas das tabelas do Supabase (sem acessar nenhum dos dois).
// Separado do script de cópia para poder ser testado sozinho.

const nulo = (v) => (v === undefined || v === '' ? null : v)
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
/** Tira campos undefined de dentro dos objetos (itens, pagamentos, mãos de obra) */
const limpo = (v) => JSON.parse(JSON.stringify(v ?? null))

/**
 * @param {Record<string, Array<{id: string} & Record<string, any>>>} fs  documentos por coleção
 * @param {Record<string, number>} numeros  contadores/numeros do Firestore
 * @param {string} lojaId
 */
export function converter(fs, numeros, lojaId) {
  const avisos = []
  const colaboradores = fs.colaboradores.map((c) => ({
    id: c.id,
    loja_id: lojaId,
    nome: c.nome,
    funcoes: c.funcoes ?? [],
    ativo: c.ativo !== false,
    comissao_padrao: num(c.comissaoPadrao),
    usuario: c.temLogin === false ? null : nulo(c.usuario),
  }))
  const idsColab = new Set(colaboradores.map((c) => c.id))

  const clientes = fs.clientes.map((c) => ({
    id: c.id,
    loja_id: lojaId,
    nome: c.nome,
    telefone: c.telefone ?? '',
    cpf_cnpj: nulo(c.cpfCnpj),
    cep: nulo(c.cep),
    endereco: nulo(c.endereco),
    email: nulo(c.email),
  }))

  const produtos = fs.produtos.map((p) => ({
    id: p.id,
    loja_id: lojaId,
    codigo: typeof p.codigo === 'number' ? p.codigo : null,
    nome: p.nome,
    marca: nulo(p.marca),
    custo: p.custo ? num(p.custo) : null,
    preco: num(p.preco),
    quantidade: num(p.quantidade),
    excluido: !!p.excluido,
  }))
  const idsProd = new Set(produtos.map((p) => p.id))

  const lancamentos = fs.lancamentos.map((l) => {
    if (!idsColab.has(l.criadoPor)) avisos.push(`Lançamento ${l.id}: quem lançou (${l.criadoPor}) não está na equipe`)
    for (const i of l.itens ?? []) if (!idsProd.has(i.produtoId)) avisos.push(`Lançamento ${l.id}: produto ${i.produtoId} não existe`)
    return {
      id: l.id,
      loja_id: lojaId,
      tipo: l.tipo,
      numero: num(l.numero),
      cliente: l.cliente ?? '',
      telefone: nulo(l.telefone),
      veiculo: l.veiculo ?? '',
      placa: nulo(l.placa),
      km: l.km ? Math.round(num(l.km)) : null,
      descricao: nulo(l.descricao),
      itens: limpo(l.itens ?? []),
      mao_de_obra: num(l.maoDeObra),
      instalador_id: nulo(l.instaladorId),
      comissao_pct: num(l.comissaoPct),
      maos_de_obra: l.maosDeObra ? limpo(l.maosDeObra) : null,
      desconto: num(l.desconto),
      pagamentos: limpo(l.pagamentos ?? []),
      nf_emitida: !!l.nfEmitida,
      nf_numero: nulo(l.nfNumero),
      situacao: l.situacao ?? 'ativo',
      origem_id: nulo(l.origemId),
      convertido_em_id: nulo(l.convertidoEmId),
      criado_por: l.criadoPor,
      criado_em: l.criadoEm,
    }
  })
  const idsLanc = new Set(lancamentos.map((l) => l.id))
  for (const l of lancamentos) {
    if (l.origem_id && !idsLanc.has(l.origem_id)) { avisos.push(`Lançamento ${l.id}: orçamento de origem ${l.origem_id} não existe (ligação removida)`); l.origem_id = null }
    if (l.convertido_em_id && !idsLanc.has(l.convertido_em_id)) { avisos.push(`Lançamento ${l.id}: convertido em ${l.convertido_em_id}, que não existe (ligação removida)`); l.convertido_em_id = null }
  }

  const movimentacoes = []
  for (const m of fs.movimentacoes) {
    if (!idsProd.has(m.produtoId) || !idsColab.has(m.colaboradorId)) {
      avisos.push(`Movimentação ${m.id}: produto ou colaborador inexistente (não copiada)`)
      continue
    }
    movimentacoes.push({
      id: m.id,
      loja_id: lojaId,
      produto_id: m.produtoId,
      tipo: m.tipo,
      quantidade: num(m.quantidade),
      colaborador_id: m.colaboradorId,
      data: m.data,
      lancamento_numero: nulo(m.lancamentoNumero),
    })
  }

  const alteracoes = []
  for (const a of fs.alteracoes) {
    if (!idsLanc.has(a.lancamentoId) || !idsColab.has(a.colaboradorId)) {
      avisos.push(`Alteração ${a.id}: lançamento ou colaborador inexistente (não copiada)`)
      continue
    }
    alteracoes.push({ id: a.id, loja_id: lojaId, lancamento_id: a.lancamentoId, colaborador_id: a.colaboradorId, data: a.data, descricao: a.descricao ?? '' })
  }

  // Numeração continua de onde parou (o maior entre o contador e o maior número já usado)
  const maior = (lista) => lista.reduce((m, x) => Math.max(m, x), 0)
  const contadores = ['orcamento', 'venda', 'servico'].map((t) => ({
    loja_id: lojaId,
    chave: t,
    valor: Math.max(num(numeros?.[t]), maior(lancamentos.filter((l) => l.tipo === t).map((l) => l.numero))),
  }))
  contadores.push({ loja_id: lojaId, chave: 'produto', valor: Math.max(num(numeros?.produto), maior(produtos.map((p) => p.codigo ?? 0))) })

  return { colaboradores, clientes, produtos, lancamentos, movimentacoes, alteracoes, contadores, avisos }
}
