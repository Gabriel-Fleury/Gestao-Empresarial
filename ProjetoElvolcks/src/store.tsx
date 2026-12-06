import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { comNulos, deAlteracao, deCliente, deColaborador, deLancamento, deLoja, deMov, deProduto } from './banco'
import { emailDoUsuario, mensagemErro, supabase } from './supabase'
import type { Alteracao, Cliente, Colaborador, Forma, Funcao, Lancamento, Loja, MovEstoque, Produto, TipoMov } from './types'
import { cpfCnpjValido, dinheiro, emailValido, formatarCep, formatarCpfCnpj, formatarTelefone, produtoComMesmoNome, telefoneValido } from './util'

export const AVISO_ADMIN = 'Apenas administradores podem ver/fazer isso'
const AVISO_DESATIVADA = 'Sua conta está desativada ou sem acesso. Fale com um administrador.'

export type NovoLancamento = Omit<Lancamento, 'id' | 'numero' | 'situacao' | 'criadoPor'>

export interface DadosPessoa {
  nome: string
  funcoes: Funcao[]
  /** Vazio = sem acesso ao sistema */
  usuario: string
  /** Só é usada ao criar o acesso ou redefinir a senha */
  senha: string
}

interface Store {
  estado: 'carregando' | 'saiu' | 'logado'
  logado: boolean
  /** Só use nas telas internas (depois do login) */
  usuario: Colaborador
  /** Dados da loja de quem está logado (nulo antes do login) */
  loja: Loja | null
  /** Motivo de ter sido desconectado (ex.: conta desativada), mostrado na tela de login */
  avisoLogin: string
  entrar: (usuario: string, senha: string) => Promise<string | null>
  sair: () => void
  trocarSenha: (atual: string, nova: string) => Promise<string | null>
  salvarPessoa: (id: string | null, dados: DadosPessoa) => Promise<string | null>
  alternarAtivo: (id: string) => Promise<void>
  isAdmin: boolean
  colaboradores: Colaborador[]
  clientes: Cliente[]
  salvarCliente: (id: string | null, dados: Omit<Cliente, 'id'>) => Promise<string | null>
  produtos: Produto[]
  lancamentos: Lancamento[]
  movimentacoes: MovEstoque[]
  alteracoes: Alteracao[]
  toast: { texto: string; tipo: 'ok' | 'erro' } | null
  avisar: (texto: string, tipo?: 'ok' | 'erro') => void
  avisoAdmin: () => void
  /** Grava e devolve o lançamento com o número definitivo; lança erro se falhar */
  lancar: (dados: NovoLancamento) => Promise<Lancamento>
  cancelar: (id: string) => Promise<void>
  editar: (id: string, mudancas: Partial<Lancamento>, descricao: string) => Promise<void>
  /** Marca o "A prazo" como pago hoje, pela forma recebida (entra no caixa do dia) */
  confirmarPagamento: (id: string, forma: Forma) => Promise<void>
  movimentarEstoque: (produtoId: string, tipo: TipoMov, quantidade: number) => Promise<void>
  novoProduto: (nome: string, marca: string, custo: number, preco: number, quantidade: number) => Promise<void>
  /** Muda nome, marca e preços; `delta` ≠ 0 também corrige a quantidade (fica no histórico como correção) */
  corrigirProduto: (id: string, dados: Pick<Produto, 'nome' | 'marca' | 'custo' | 'preco'>, delta: number) => Promise<boolean>
  /** Tira o produto do estoque (só administrador); o histórico continua com o nome dele */
  excluirProduto: (id: string) => Promise<boolean>
  produto: (id: string) => Produto | undefined
  colaborador: (id?: string) => Colaborador | undefined
}

const Ctx = createContext<Store | null>(null)

type Linha = Record<string, unknown>
type ComId = { id: string }

/** O Supabase entrega no máximo 1.000 linhas por vez: busca em páginas até acabar */
async function tudo<T>(tabela: string, mapa: (r: Linha) => T, ordem: string): Promise<T[]> {
  const POR_VEZ = 1000
  const saida: T[] = []
  for (let de = 0; ; de += POR_VEZ) {
    const { data, error } = await supabase.from(tabela).select('*').order(ordem, { ascending: false }).order('id').range(de, de + POR_VEZ - 1)
    if (error) throw error
    saida.push(...data.map(mapa))
    if (data.length < POR_VEZ) return saida
  }
}

const porCriadoEm = (l: Lancamento[]) => l.sort((a, b) => b.criadoEm.localeCompare(a.criadoEm))
const porData = <T extends { data: string }>(l: T[]) => l.sort((a, b) => b.data.localeCompare(a.data))

/** Põe (ou troca) um registro na lista, mantendo a ordem */
const colocar = <T extends ComId>(lista: T[], novo: T, ordenar?: (l: T[]) => T[]) => {
  const r = lista.some((x) => x.id === novo.id) ? lista.map((x) => (x.id === novo.id ? novo : x)) : [novo, ...lista]
  return ordenar ? ordenar(r) : r
}

/** Aplica no estado uma mudança recebida ao vivo de outro aparelho */
const aoVivo = <T extends ComId>(set: Dispatch<SetStateAction<T[]>>, mapa: (r: Linha) => T, ordenar?: (l: T[]) => T[]) =>
  (p: RealtimePostgresChangesPayload<Linha>) => {
    if (p.eventType === 'DELETE') set((l) => l.filter((x) => x.id !== (p.old as Linha).id))
    else set((l) => colocar(l, mapa(p.new as Linha), ordenar))
  }

export function StoreProvider({ children }: { children: ReactNode }) {
  const [uid, setUid] = useState<string | null | undefined>(undefined) // undefined = ainda verificando
  const [colaboradores, setColaboradores] = useState<(Colaborador & { lojaId: string })[] | null>(null)
  const [loja, setLoja] = useState<Loja | null>(null)
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [todosProdutos, setProdutos] = useState<Produto[]>([])
  // Excluídos ficam fora das listas, mas `produto(id)` ainda acha (lançamentos e histórico antigos)
  const produtos = todosProdutos.filter((p) => !p.excluido)
  const [lancamentos, setLancamentos] = useState<Lancamento[]>([])
  const [movimentacoes, setMovs] = useState<MovEstoque[]>([])
  const [alteracoes, setAlteracoes] = useState<Alteracao[]>([])
  const [toast, setToast] = useState<Store['toast']>(null)
  const [avisoLogin, setAvisoLogin] = useState('')

  const usuario = colaboradores?.find((c) => c.uid && c.uid === uid)
  const lojaId = usuario?.lojaId
  const logado = !!usuario?.ativo
  const isAdmin = logado && usuario.funcoes.includes('admin')
  const estado: Store['estado'] = uid === undefined || (uid && colaboradores === null) ? 'carregando' : logado ? 'logado' : 'saiu'

  const timer = useRef<number>(undefined)
  const avisar = useCallback((texto: string, tipo: 'ok' | 'erro' = 'ok') => {
    setToast({ texto, tipo })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(null), 3200)
  }, [])
  const falhou = (e: unknown) => avisar(mensagemErro(e), 'erro')

  const desconectar = useCallback((motivo: string) => {
    setAvisoLogin(motivo)
    supabase.auth.signOut()
  }, [])

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_evento, sessao) => setUid(sessao?.user.id ?? null))
    return () => data.subscription.unsubscribe()
  }, [])

  // A equipe é lida assim que alguém entra: é ela que diz quem é o usuário, de que loja é e se ainda está ativo
  useEffect(() => {
    if (!uid) return setColaboradores(null)
    let vivo = true
    supabase.from('colaboradores').select('*').order('nome').then(({ data, error }) => {
      if (!vivo) return
      if (error) return desconectar(mensagemErro(error))
      setColaboradores(data.map(deColaborador))
    })
    return () => {
      vivo = false
    }
  }, [uid, desconectar])

  useEffect(() => {
    if (colaboradores && uid && !logado) desconectar(AVISO_DESATIVADA)
  }, [colaboradores, uid, logado, desconectar])

  // Demais dados: só depois de confirmado o acesso, e atualizados ao vivo entre os aparelhos
  useEffect(() => {
    if (!logado || !lojaId) return
    let vivo = true
    const carregar = async () => {
      try {
        const [lj, cols, cls, prs, lcs, mvs, alts] = await Promise.all([
          supabase.from('lojas').select('*').eq('id', lojaId).single(),
          tudo('colaboradores', deColaborador, 'criado_em'),
          tudo('clientes', deCliente, 'criado_em'),
          tudo('produtos', deProduto, 'criado_em'),
          tudo('lancamentos', deLancamento, 'criado_em'),
          supabase.from('movimentacoes').select('*').order('data', { ascending: false }).limit(300),
          tudo('alteracoes', deAlteracao, 'data'),
        ])
        if (lj.error) throw lj.error
        if (mvs.error) throw mvs.error
        if (!vivo) return
        setLoja(deLoja(lj.data))
        setColaboradores(cols.sort((a, b) => a.nome.localeCompare(b.nome)))
        setClientes(cls)
        setProdutos(prs)
        setLancamentos(porCriadoEm(lcs))
        setMovs(mvs.data.map(deMov))
        setAlteracoes(porData(alts))
      } catch (e) {
        console.error(e)
        avisar(mensagemErro(e), 'erro')
      }
    }

    const filtro = `loja_id=eq.${lojaId}`
    const canal = supabase.channel(`loja-${lojaId}`)
    const ouvir = (table: string, aplicar: (p: RealtimePostgresChangesPayload<Linha>) => void) =>
      canal.on('postgres_changes', { event: '*', schema: 'public', table, filter: filtro }, aplicar)
    ouvir('colaboradores', aoVivo(setColaboradores as Dispatch<SetStateAction<(Colaborador & { lojaId: string })[]>>, deColaborador, (l) => l.sort((a, b) => a.nome.localeCompare(b.nome))))
    ouvir('clientes', aoVivo(setClientes, deCliente))
    ouvir('produtos', aoVivo(setProdutos, deProduto))
    ouvir('lancamentos', aoVivo(setLancamentos, deLancamento, porCriadoEm))
    ouvir('movimentacoes', aoVivo(setMovs, deMov, (l) => porData(l).slice(0, 300)))
    ouvir('alteracoes', aoVivo(setAlteracoes, deAlteracao, porData))
    canal.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'lojas', filter: `id=eq.${lojaId}` }, (p) => setLoja(deLoja(p.new as Linha)))
    // Ao conectar (e ao reconectar depois de cair a internet), recarrega tudo para não perder nada
    canal.subscribe((status) => {
      if (status === 'SUBSCRIBED') carregar()
    })
    return () => {
      vivo = false
      supabase.removeChannel(canal)
    }
  }, [logado, lojaId, avisar])

  /** Traz de novo um lançamento logo após gravar (não depende só do ao vivo) */
  const atualizarLanc = async (id: string) => {
    const { data } = await supabase.from('lancamentos').select('*').eq('id', id).maybeSingle()
    if (data) setLancamentos((l) => colocar(l, deLancamento(data), porCriadoEm))
  }
  const atualizarProdutos = async (ids: string[]) => {
    if (!ids.length) return
    const { data } = await supabase.from('produtos').select('*').in('id', ids)
    if (data) setProdutos((l) => data.reduce((acc, r) => colocar(acc, deProduto(r)), l))
  }
  const rpc = async <T = unknown,>(funcao: string, args: object) => {
    const { data, error } = await supabase.rpc(funcao, args)
    if (error) throw error
    return data as T
  }

  const lancar = async (dados: NovoLancamento): Promise<Lancamento> => {
    // No banco: número (V-1, V-2…) que nunca se repete, conversão do orçamento e baixa no estoque, tudo junto
    const novo = deLancamento(await rpc<Linha>('lancar', { p: dados }))
    setLancamentos((l) => colocar(l, novo, porCriadoEm))
    if (dados.origemId) atualizarLanc(dados.origemId)
    if (dados.tipo !== 'orcamento') atualizarProdutos(dados.itens.map((i) => i.produtoId))
    return novo
  }

  const cancelar = async (id: string) => {
    if (!isAdmin) return avisar(AVISO_ADMIN, 'erro')
    const l = lancamentos.find((x) => x.id === id)
    if (!l || l.situacao === 'cancelado') return
    try {
      await rpc('cancelar_lancamento', { p_id: id })
      avisar(`${codigo(l)} cancelado`)
      atualizarLanc(id)
      atualizarProdutos(l.itens.map((i) => i.produtoId))
    } catch (e) {
      falhou(e)
    }
  }

  const confirmarPagamento = async (id: string, forma: Forma) => {
    if (!isAdmin) return avisar(AVISO_ADMIN, 'erro')
    const l = lancamentos.find((x) => x.id === id)
    if (!l || l.situacao === 'cancelado') return
    const prazo = l.pagamentos.find((p) => p.forma === 'A prazo')
    try {
      await rpc('confirmar_pagamento', { p_id: id, p_forma: forma, p_descricao: `Pagamento a prazo confirmado: ${dinheiro(prazo?.valor ?? 0)} recebido em ${forma}` })
      avisar(`Pagamento de ${codigo(l)} confirmado — entrou no caixa de hoje`)
      atualizarLanc(id)
    } catch (e) {
      falhou(e)
    }
  }

  const editar = async (id: string, mudancas: Partial<Lancamento>, descricao: string) => {
    if (!isAdmin) return avisar(AVISO_ADMIN, 'erro')
    const l = lancamentos.find((x) => x.id === id)
    try {
      // Campo apagado na edição (ex.: telefone em branco) vai como null; o estoque acompanha a diferença das peças
      await rpc('editar_lancamento', { p_id: id, p_mudancas: comNulos(mudancas), p_descricao: descricao })
      avisar('Alteração salva e registrada no histórico')
      atualizarLanc(id)
      if (l && mudancas.itens) atualizarProdutos([...new Set([...l.itens, ...mudancas.itens].map((i) => i.produtoId))])
    } catch (e) {
      falhou(e)
    }
  }

  const movimentarEstoque = async (produtoId: string, tipo: TipoMov, quantidade: number) => {
    try {
      await rpc('movimentar_estoque', { p_produto: produtoId, p_tipo: tipo, p_qtd: quantidade })
      atualizarProdutos([produtoId])
    } catch (e) {
      falhou(e)
    }
  }

  const novoProduto = async (nome: string, marca: string, custo: number, preco: number, quantidade: number) => {
    const igual = produtoComMesmoNome(produtos, nome)
    if (igual) return avisar(`Já existe um produto com esse nome: ${igual.nome}${igual.codigo ? ` (código ${igual.codigo})` : ''}`, 'erro')
    try {
      // No banco: o código do produto (1, 2, 3…) nunca se repete
      const num = await rpc<number>('novo_produto', { p_nome: nome, p_marca: marca, p_custo: custo, p_preco: preco, p_qtd: quantidade })
      avisar(`${nome} cadastrado com o código ${num}`)
      const { data } = await supabase.from('produtos').select('*').eq('codigo', num).eq('loja_id', lojaId!).maybeSingle()
      if (data) setProdutos((l) => colocar(l, deProduto(data)))
    } catch (e) {
      falhou(e)
    }
  }

  const corrigirProduto = async (id: string, d: Pick<Produto, 'nome' | 'marca' | 'custo' | 'preco'>, delta: number) => {
    const igual = produtoComMesmoNome(produtos, d.nome, id)
    if (igual) {
      avisar(`Já existe um produto com esse nome: ${igual.nome}${igual.codigo ? ` (código ${igual.codigo})` : ''}`, 'erro')
      return false
    }
    try {
      await rpc('corrigir_produto', { p_id: id, p_nome: d.nome, p_marca: d.marca ?? '', p_custo: d.custo ?? 0, p_preco: d.preco, p_delta: delta })
      atualizarProdutos([id])
      return true
    } catch (e) {
      falhou(e)
      return false
    }
  }

  const excluirProduto = async (id: string) => {
    if (!isAdmin) {
      avisar(AVISO_ADMIN, 'erro')
      return false
    }
    try {
      await rpc('excluir_produto', { p_id: id })
      atualizarProdutos([id])
      return true
    } catch (e) {
      falhou(e)
      return false
    }
  }

  const entrar = async (login: string, senha: string) => {
    setAvisoLogin('')
    const { error } = await supabase.auth.signInWithPassword({ email: emailDoUsuario(login), password: senha })
    return error ? mensagemErro(error) : null
  }

  const trocarSenha = async (atual: string, nova: string) => {
    const { data } = await supabase.auth.getUser()
    const email = data.user?.email
    if (!email) return 'Entre de novo e tente outra vez.'
    if (nova.length < 6) return 'A nova senha precisa ter pelo menos 6 caracteres.'
    // Confere a senha atual entrando de novo com ela
    const conferir = await supabase.auth.signInWithPassword({ email, password: atual })
    if (conferir.error) {
      const m = mensagemErro(conferir.error)
      return m === 'Usuário ou senha incorretos.' ? 'A senha atual está incorreta.' : m
    }
    const { error } = await supabase.auth.updateUser({ password: nova })
    if (error) return mensagemErro(error)
    avisar('Senha alterada')
    return null
  }

  const salvarPessoa = async (id: string | null, d: DadosPessoa) => {
    if (!isAdmin || !colaboradores) return AVISO_ADMIN
    const nome = d.nome.trim()
    const login = d.usuario.trim().toLowerCase()
    const atual = colaboradores.find((c) => c.id === id)
    if (nome.length < 2) return 'Informe o nome.'
    if (!d.funcoes.length) return 'Escolha pelo menos uma função.'
    if (atual && atual.id === usuario!.id && !d.funcoes.includes('admin')) return 'Você não pode tirar o seu próprio acesso de administrador.'
    if (atual && atual.id === usuario!.id && (login !== atual.usuario || d.senha)) return 'Você não pode mudar ou tirar o seu próprio acesso.'
    if (login) {
      if (!/^[a-z0-9._-]{3,20}$/.test(login)) return 'Usuário: de 3 a 20 letras minúsculas, números, ponto, hífen ou _ (sem espaço nem acento).'
      if (colaboradores.some((c) => c.id !== id && c.usuario === login)) return 'Esse usuário já existe. Escolha outro.'
      if (!atual?.uid && !d.senha) return 'Defina uma senha para o acesso.'
      if (d.senha && d.senha.length < 6) return 'A senha precisa ter pelo menos 6 caracteres.'
    }
    try {
      // No banco, de uma vez: cadastro, conta de login (criar, trocar usuário, redefinir senha ou tirar o acesso)
      await rpc('salvar_colaborador', { p_id: id, p_nome: nome, p_funcoes: d.funcoes, p_usuario: login || null, p_senha: d.senha || null })
    } catch (e) {
      return mensagemErro(e)
    }
    const { data } = await supabase.from('colaboradores').select('*').order('nome')
    if (data) setColaboradores(data.map(deColaborador))
    avisar(atual ? 'Dados salvos' : `${nome} cadastrado${login ? ` — já pode entrar como "${login}"` : ''}`)
    return null
  }

  const salvarCliente = async (id: string | null, d: Omit<Cliente, 'id'>) => {
    const nome = d.nome.trim()
    const telefone = formatarTelefone(d.telefone)
    if (nome.length < 2) return 'Informe o nome do cliente.'
    if (!telefoneValido(telefone)) return 'Informe o telefone com DDD, ex.: (66) 99956-0726.'
    const mesmo = clientes.find((c) => c.id !== id && c.telefone === telefone)
    if (mesmo) return `Esse telefone já está cadastrado para ${mesmo.nome}.`
    const cpfCnpj = formatarCpfCnpj(d.cpfCnpj ?? '')
    const cep = formatarCep(d.cep ?? '')
    const endereco = (d.endereco ?? '').trim()
    const email = (d.email ?? '').trim().toLowerCase()
    if (cpfCnpj && !cpfCnpjValido(cpfCnpj)) return 'CPF/CNPJ inválido. Confira os números.'
    const mesmoDoc = cpfCnpj && clientes.find((c) => c.id !== id && c.cpfCnpj === cpfCnpj)
    if (mesmoDoc) return `Esse CPF/CNPJ já está cadastrado para ${mesmoDoc.nome}.`
    if (cep && cep.length !== 9) return 'CEP incompleto, ex.: 78000-000.'
    if (email && !emailValido(email)) return 'E-mail inválido.'
    // Campo apagado no formulário vira vazio no banco
    const linha = { nome, telefone, cpf_cnpj: cpfCnpj || null, cep: cep || null, endereco: endereco || null, email: email || null }
    const { data, error } =
      id === null
        ? await supabase.from('clientes').insert({ ...linha, loja_id: lojaId }).select().single()
        : await supabase.from('clientes').update(linha).eq('id', id).select().single()
    if (error) return mensagemErro(error)
    setClientes((l) => colocar(l, deCliente(data)))
    avisar(id === null ? `${nome} cadastrado` : 'Dados do cliente salvos')
    return null
  }

  const alternarAtivo = async (id: string) => {
    if (!isAdmin) return avisar(AVISO_ADMIN, 'erro')
    if (id === usuario!.id) return avisar('Você não pode desativar a sua própria conta.', 'erro')
    const c = colaboradores?.find((x) => x.id === id)
    if (!c) return
    const { data, error } = await supabase.from('colaboradores').update({ ativo: !c.ativo }).eq('id', id).select().single()
    if (error) return falhou(error)
    setColaboradores((l) => l && colocar(l, deColaborador(data), (x) => x.sort((a, b) => a.nome.localeCompare(b.nome))))
    avisar(`${c.nome} ${c.ativo ? 'desativado — não consegue mais entrar' : 'reativado'}`)
  }

  const value: Store = {
    estado, logado, usuario: usuario!, loja, avisoLogin, isAdmin, entrar, sair: () => supabase.auth.signOut(), trocarSenha, salvarPessoa, alternarAtivo,
    colaboradores: colaboradores ?? [], clientes, salvarCliente, produtos, lancamentos, movimentacoes, alteracoes, toast, avisar,
    avisoAdmin: () => avisar(AVISO_ADMIN, 'erro'),
    lancar, cancelar, editar, confirmarPagamento, movimentarEstoque, novoProduto, corrigirProduto, excluirProduto,
    produto: (id) => todosProdutos.find((p) => p.id === id),
    colaborador: (id) => colaboradores?.find((c) => c.id === id),
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore fora do StoreProvider')
  return s
}

export const codigo = (l: Pick<Lancamento, 'tipo' | 'numero'>) =>
  `${l.tipo === 'orcamento' ? 'O' : l.tipo === 'venda' ? 'V' : 'S'}-${l.numero}`
