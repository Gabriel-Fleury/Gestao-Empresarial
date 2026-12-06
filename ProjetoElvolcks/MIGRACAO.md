# Migração Firebase → Supabase + Cloudflare Pages

Branch: `migracao-supabase`. O sistema atual continua no ar no Firebase, sem mudança nenhuma, até a troca (parte 4).
Nada desta branch é publicado no Firebase: o fluxo do GitHub Actions só roda na `main`.

## O que mudou no código

| Antes (Firebase) | Agora (Supabase) |
|---|---|
| `src/firebase.ts` | `src/supabase.ts` (conexão e mensagens de erro) e `src/banco.ts` (converte as linhas do banco para os mesmos tipos de antes) |
| `firestore.rules` | `supabase/esquema.sql`: tabelas, regras de acesso (RLS) e funções |
| Gravações em lote no navegador | Funções no banco (`lancar`, `cancelar_lancamento`, `editar_lancamento`, `confirmar_pagamento`, `movimentar_estoque`, `novo_produto`, `corrigir_produto`, `excluir_produto`, `salvar_colaborador`): ou tudo acontece, ou nada |
| `onSnapshot` | Supabase Realtime (um canal por loja; ao reconectar, recarrega tudo) |
| `LOJA` fixo no `util.ts` | Tabela `lojas` (nome, razão social, CNPJ, endereço, telefones, logo) |
| Coleção `acessos` | Coluna `user_id` em `colaboradores` |
| `scripts/instalar.mjs` | `scripts/copiar-firestore.mjs` + `supabase/criar-acessos.sql` |

As telas não mudaram. Mudanças que a equipe pode notar:

- **Redefinir senha** de um funcionário agora funciona direto pelo botão "Editar / senha", sem precisar apagar a conta em lugar nenhum.
- **Trocar o nome de usuário** mantém a mesma conta (não precisa mais de senha nova).
- **Senhas**: o Firebase não deixa exportar as senhas, então cada pessoa recebe uma senha provisória na troca e cria a sua em "Trocar senha".

Multiempresa: toda tabela tem `loja_id`, e as regras do banco só mostram os dados da loja de quem está logado. A numeração O/V/S e o código dos produtos são separados por loja. Os nomes de usuário são únicos no sistema todo (viram o login), então a equipe de outra loja usa nomes diferentes.

O esquema foi testado num Postgres local: lançar, converter, editar com diferença de estoque, cancelar, a prazo, numeração por loja, funcionário x administrador, conta desativada e isolamento entre duas lojas.

---

## Parte 1 — Banco no Supabase (uma vez)

1. Supabase → **SQL Editor** → **New query**. Cole todo o `supabase/esquema.sql` e clique em **Run**. Deve aparecer "Success. No rows returned".
2. **Authentication → Sign In / Providers**: desligue **Allow new users to sign up**. As contas agora são criadas pelo próprio banco (por um administrador no sistema), então ninguém precisa se cadastrar sozinho. Deixe o provedor **Email** ligado.

## Parte 2 — Copiar os dados (no seu computador)

1. Na pasta `ProjetoElvolcks`, rode `git pull` na branch `migracao-supabase` e `npm install`.
2. Copie `.env.migracao.example` para `.env.migracao` e preencha:
   - `SUPABASE_SECRET_KEY`: Supabase → **Project Settings → API Keys → Secret keys** (começa com `sb_secret_`). Essa chave ignora as regras do banco: fica só nesse arquivo, que o `.gitignore` impede de ir para o GitHub.
   - `FIREBASE_SENHA`: a sua senha atual do sistema.
3. `npm run copiar-dados` → só lê o Firestore e mostra quantos registros e avisos existem. Não grava nada.
4. `npm run copiar-dados -- --confirmar` → grava no Supabase e confere as quantidades no fim.
5. Só na primeira vez: SQL Editor → cole `supabase/criar-acessos.sql` → **Run**. A tabela de resultado mostra o usuário e a senha provisória de cada pessoa. Anote.

A leitura do Firestore gasta uma leitura por registro (alguns milhares), bem dentro do limite grátis do dia.

Pode repetir os passos 3 e 4 quantas vezes quiser: cada cópia apaga os dados da loja no Supabase (menos equipe e logins) e copia tudo de novo. Ou seja, o que você lançar testando no sistema novo some na próxima cópia.

## Parte 3 — Testar no seu computador

1. Copie `.env.example` para `.env.local` (já vem com as chaves públicas).
2. `npm run dev` e entre com o seu usuário e a senha provisória.
3. Abra em dois aparelhos (ou duas abas) e lance algo num deles: o outro deve atualizar sozinho.

## Parte 4 — Cloudflare Pages

### Criar o projeto (uma vez)

1. Cloudflare → **Workers & Pages** → **Create application** → aba **Pages** → **Connect to Git** (se a tela abrir em "Workers", procure o link "Looking to deploy Pages? Get started").
2. Autorize o GitHub e escolha o repositório **Gestao-Empresarial**.
3. Configure:
   - **Project name**: `gestao-empresarial` (vira `gestao-empresarial.pages.dev`; se estiver ocupado, use outro nome neutro, como `gestao-lojas`)
   - **Production branch**: `main`
   - **Framework preset**: `React (Vite)`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
   - **Root directory (advanced)**: `ProjetoElvolcks`
   - **Environment variables**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (os valores do `.env.example`) e `NODE_VERSION` = `22`
4. **Save and Deploy**. O primeiro build usa a `main` (ainda a versão Firebase); tudo bem, ninguém usa esse endereço ainda.
5. No projeto → **Settings → Variables and Secrets**: confira se as três variáveis estão também em **Preview** (não só em Production). Se não estiverem, adicione.
6. O Cloudflare publica uma branch a cada `git push` nela. Como a `migracao-supabase` já estava no GitHub antes do projeto existir, faça um push para disparar o primeiro: `git commit --allow-empty -m "Publicar teste"` e `git push`. Ela fica num endereço de teste: `https://migracao-supabase.<projeto>.pages.dev`.

Teste no celular e no computador da loja pelo endereço de teste antes de seguir.

### A troca (quando você aprovar)

Escolha um momento sem movimento (ex.: fim do dia).

1. Avise a equipe para não lançar nada no sistema antigo a partir de agora.
2. Rode a cópia final: `npm run copiar-dados -- --confirmar`.
3. GitHub → **Settings → Secrets and variables → Actions → Variables** → **New repository variable**: `NOVO_ENDERECO` = `https://<projeto>.pages.dev`.
4. Junte a branch na `main` (GitHub → **Pull requests → New** → `migracao-supabase` → `main` → **Merge**).
   - O Cloudflare publica a versão Supabase no endereço principal.
   - O GitHub Actions troca o `elvolcks-auto-som.web.app` por uma página que leva ao endereço novo.
5. Firebase → **Firestore → Regras**: troque por somente leitura, para o banco antigo virar só uma cópia de segurança:
   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /{document=**} {
         allow read: if request.auth != null;
         allow write: if false;
       }
     }
   }
   ```
6. Passe a cada pessoa o endereço novo, o usuário e a senha provisória.

Se algo der errado depois da troca: as regras antigas estão no `firestore.rules` e o código antigo está no histórico da `main`; dá para voltar ao Firebase com os dados até o momento da troca.

## Observações

- **Plano grátis do Supabase**: o projeto pausa depois de 7 dias sem nenhum acesso. Com uso diário isso não acontece. Não há backup automático no grátis; o backup diário vem no plano Pro.
- **Logo por loja**: a coluna `lojas.logo_url` já existe. Sem ela, o sistema usa a logo padrão. O nome "ELVOLCKS / AUTO SOM" no menu lateral ainda está fixo no `App.tsx` (fica para quando entrar a segunda loja).
- **Otimizações de leitura** (filtrar por data, paginar, resumos) ficam para o passo seguinte, como combinado. A carga inicial já busca em páginas de 1.000 registros, porque o Supabase entrega no máximo 1.000 por vez.
- Depois da troca, apagar da branch principal: `firebase.json`, `.firebaserc`, `firestore.rules`, `firestore.indexes.json` e a dependência `firebase` (só o script de cópia usa).
