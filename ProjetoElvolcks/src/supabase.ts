import { createClient } from '@supabase/supabase-js'

// Chaves públicas (podem ir para o navegador: quem protege os dados são as regras do banco, em supabase/esquema.sql).
// Ficam em .env.local no computador e nas variáveis de ambiente do Cloudflare Pages.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const chave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
if (!url || !chave) throw new Error('Faltam VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY (veja .env.example).')

export const supabase = createClient(url, chave)

/** Domínio dos e-mails internos de login (o mesmo de public.dominio_login() no banco) */
const DOMINIO_LOGIN = 'gestao-empresarial.app'

/** A equipe entra com um nome de usuário; por baixo, o login usa um e-mail interno (nenhum e-mail é enviado). */
export const emailDoUsuario = (usuario: string) => `${usuario.trim().toLowerCase()}@${DOMINIO_LOGIN}`

/** Mensagem em português para os erros mais comuns do Supabase e das funções do banco. */
export function mensagemErro(e: unknown): string {
  const err = (e ?? {}) as { code?: string; message?: string; status?: number; name?: string }
  const code = err.code ?? ''
  const msg = err.message ?? ''
  if (code === 'invalid_credentials' || code === 'email_address_invalid' || msg === 'Invalid login credentials') return 'Usuário ou senha incorretos.'
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit' || err.status === 429) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.'
  if (code === 'weak_password') return 'A senha precisa ter pelo menos 6 caracteres.'
  if (code === 'same_password') return 'A nova senha precisa ser diferente da atual.'
  if (err.name === 'AuthRetryableFetchError' || msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('Load failed'))
    return 'Sem conexão com a internet. Confira e tente de novo.'
  // Mensagens escritas por nós nas funções do banco (raise exception) já vêm em português
  if (code === 'P0001') return msg
  if (code === '42501') return /permission denied|row-level security/i.test(msg) ? 'Sem permissão para isso.' : msg
  if (code === '23505') return /duplicate key/i.test(msg) ? 'Já existe um cadastro igual.' : msg
  return 'Algo deu errado. Tente de novo.'
}
