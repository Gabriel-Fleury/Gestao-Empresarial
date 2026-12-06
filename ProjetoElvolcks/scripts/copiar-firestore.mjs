// Copia os dados da loja do Firestore para o Supabase.
//
// Uso (no seu computador, dentro de ProjetoElvolcks):
//   1. Crie o arquivo .env.migracao (veja .env.migracao.example). Ele NUNCA vai para o GitHub.
//   2. npm run copiar-dados                 → só lê o Firestore e mostra o que seria copiado
//   3. npm run copiar-dados -- --confirmar  → apaga os dados da loja no Supabase e copia tudo de novo
//
// Pode rodar quantas vezes quiser: cada cópia deixa o Supabase igual ao Firestore daquele momento.
// A equipe e as contas de login do Supabase são mantidas (só nome, funções e ativo são atualizados).
// Na primeira vez, depois da cópia, rode supabase/criar-acessos.sql para criar os logins.

import { createClient } from '@supabase/supabase-js'
import { initializeApp } from 'firebase/app'
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth'
import { collection, doc, getDoc, getDocs, getFirestore } from 'firebase/firestore'
import { converter } from './converter.mjs'

const env = (k) => {
  const v = process.env[k]?.trim()
  if (!v) {
    console.error(`Falta ${k} no arquivo .env.migracao`)
    process.exit(1)
  }
  return v
}
const confirmar = process.argv.includes('--confirmar')

// Dados da loja (antes ficavam fixos no util.ts). Depois dá para mudar direto na tabela lojas.
const LOJA = {
  slug: 'elvolcks',
  nome: 'Elvolcks Auto Som e Acessórios',
  razao_social: 'M.F Martins LTDA',
  cnpj: '18.980.124/0001-46',
  endereco: 'Rua J, nº 165, Setor Bela Vista, Barra do Garças – MT',
  cep: '78603-222',
  whatsapp: '(66) 99956-0726',
  telefone: '(66) 99216-8222',
}

// ---------- 1. Lê o Firestore (com o login de um administrador, como no sistema) ----------
const firebase = initializeApp({
  apiKey: 'AIzaSyDDe6z_Zmx-4HhOM-iCDcv8B5qcoHYOiiQ',
  authDomain: 'elvolcks-auto-som.firebaseapp.com',
  projectId: 'elvolcks-auto-som',
})
await signInWithEmailAndPassword(getAuth(firebase), `${env('FIREBASE_USUARIO').toLowerCase()}@elvolcks-auto-som.firebaseapp.com`, env('FIREBASE_SENHA'))
const fsdb = getFirestore(firebase)
const COLECOES = ['colaboradores', 'clientes', 'produtos', 'lancamentos', 'movimentacoes', 'alteracoes']
const fs = {}
for (const c of COLECOES) {
  fs[c] = (await getDocs(collection(fsdb, c))).docs.map((d) => ({ ...d.data(), id: d.id }))
}
const numeros = (await getDoc(doc(fsdb, 'contadores', 'numeros'))).data() ?? {}
console.log('\nFirestore:')
for (const c of COLECOES) console.log(`  ${c.padEnd(14)} ${fs[c].length}`)

// ---------- 2. Supabase com a chave secret (ignora as regras; só roda no seu computador) ----------
const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), { auth: { persistSession: false, autoRefreshToken: false } })
const falha = (etapa, error) => {
  console.error(`\nErro em ${etapa}:`, error.message ?? error)
  process.exit(1)
}

let { data: loja, error } = await sb.from('lojas').select('id').eq('slug', LOJA.slug).maybeSingle()
if (error) falha('ler a loja', error)
const dados = converter(fs, numeros, loja?.id ?? '(nova)')
if (dados.avisos.length) {
  console.log(`\nAvisos (${dados.avisos.length}):`)
  for (const a of dados.avisos.slice(0, 30)) console.log('  -', a)
  if (dados.avisos.length > 30) console.log(`  … e mais ${dados.avisos.length - 30}`)
}
console.log('\nNumeração que vai continuar:', dados.contadores.map((c) => `${c.chave} ${c.valor}`).join(', '))

if (!confirmar) {
  console.log('\nNada foi gravado. Para copiar de verdade: npm run copiar-dados -- --confirmar')
  process.exit(0)
}

// Loja (cria na primeira vez; depois mantém o que estiver lá)
if (!loja) {
  ;({ data: loja, error } = await sb.from('lojas').insert(LOJA).select('id').single())
  if (error) falha('criar a loja', error)
  console.log('\nLoja criada.')
}
const final = converter(fs, numeros, loja.id)

// Apaga os dados da loja (menos equipe e logins), do mais dependente para o menos
for (const t of ['alteracoes', 'movimentacoes', 'lancamentos', 'produtos', 'clientes', 'contadores']) {
  const { error } = await sb.from(t).delete().eq('loja_id', loja.id)
  if (error) falha(`limpar ${t}`, error)
}

const gravar = async (tabela, linhas, conflito = 'id') => {
  for (let i = 0; i < linhas.length; i += 500) {
    const { error } = await sb.from(tabela).upsert(linhas.slice(i, i + 500), { onConflict: conflito })
    if (error) falha(`gravar ${tabela}`, error)
  }
}
// Equipe: quem já existe no Supabase só tem nome, funções e ativo atualizados (o login fica como está)
const { data: existentes, error: e1 } = await sb.from('colaboradores').select('id').eq('loja_id', loja.id)
if (e1) falha('ler a equipe', e1)
const jaTem = new Set(existentes.map((c) => c.id))
await gravar('colaboradores', final.colaboradores.filter((c) => !jaTem.has(c.id)))
for (const c of final.colaboradores.filter((c) => jaTem.has(c.id))) {
  const { error } = await sb.from('colaboradores').update({ nome: c.nome, funcoes: c.funcoes, ativo: c.ativo, comissao_padrao: c.comissao_padrao }).eq('id', c.id)
  if (error) falha('atualizar a equipe', error)
}
await gravar('clientes', final.clientes)
await gravar('produtos', final.produtos)
// Primeiro sem as ligações orçamento ↔ convertido (a ordem de gravação não importa), depois com elas
await gravar('lancamentos', final.lancamentos.map((l) => ({ ...l, origem_id: null, convertido_em_id: null })))
await gravar('lancamentos', final.lancamentos.filter((l) => l.origem_id || l.convertido_em_id))
await gravar('movimentacoes', final.movimentacoes)
await gravar('alteracoes', final.alteracoes)
await gravar('contadores', final.contadores, 'loja_id,chave')

// ---------- 3. Confere ----------
console.log('\nSupabase (conferência):')
let ok = true
for (const [tabela, esperado] of Object.entries({ colaboradores: final.colaboradores.length, clientes: final.clientes.length, produtos: final.produtos.length, lancamentos: final.lancamentos.length, movimentacoes: final.movimentacoes.length, alteracoes: final.alteracoes.length })) {
  const { count, error } = await sb.from(tabela).select('*', { count: 'exact', head: true }).eq('loja_id', loja.id)
  if (error) falha(`contar ${tabela}`, error)
  const bate = tabela === 'colaboradores' ? count >= esperado : count === esperado
  ok &&= bate
  console.log(`  ${tabela.padEnd(14)} ${count}${bate ? '' : `  ← esperado ${esperado}`}`)
}
const { data: semLogin } = await sb.from('colaboradores').select('usuario').eq('loja_id', loja.id).not('usuario', 'is', null).is('user_id', null)
console.log(ok ? '\nCópia concluída.' : '\nA cópia terminou com diferenças: confira acima.')
if (semLogin?.length) console.log(`Ainda sem conta de login: ${semLogin.map((c) => c.usuario).join(', ')} → rode supabase/criar-acessos.sql no SQL Editor.`)
process.exit(ok ? 0 : 1)
