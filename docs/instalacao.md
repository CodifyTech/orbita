# Instalação

O `@codifytech/orbita` é um pacote **privado**, publicado no **GitHub Packages** da organização
CodifyTech. Isso significa que o npm precisa saber (1) onde procurar os pacotes `@codifytech/*` e
(2) quem é você. Você faz isso uma única vez por máquina.

> **Versões:** a `0.1.0` tem só a base (banner, `help`, config). `dev`, `doctor`, `parar`, `setup` e
> `init` chegam na `0.2.0`.

## 1. Criar o token

1. No GitHub, abra **Settings → Developer settings → Personal access tokens → Tokens (classic)**.
2. **Generate new token (classic)** e marque apenas o escopo **`read:packages`**.
3. Copie o token (`ghp_…`). Ele só aparece uma vez.
4. Se a organização usa SSO, clique em **Configure SSO** ao lado do token e autorize a CodifyTech.

## 2. Configurar o `~/.npmrc`

Na sua pasta de usuário (`C:\Users\<você>\.npmrc` no Windows, `~/.npmrc` no Linux e no macOS), adicione:

```ini
@codifytech:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=SEU_TOKEN_AQUI
```

- A primeira linha manda **só** os pacotes `@codifytech/*` para o GitHub Packages. O resto do npm
  continua igual.
- A segunda linha é a sua autenticação. **Nunca** coloque o token num `.npmrc` que vai para o git.

## 3. Instalar

```bash
# No projeto (recomendado): fixa a versão do Órbita no lockfile, para o time todo
bun install --save-dev @codifytech/orbita

# Opcional: o comando `codify` disponível em qualquer pasta
bun install --global @codifytech/orbita
```

> **Instale com o `bun`.** O `npm install` não funcionou para este pacote; o caminho testado e
> suportado é o `bun install`.

O `codify` global procura o Órbita instalado no `node_modules` do projeto e, se achar, delega a ele.
Por isso o `orbita.config.mjs` do projeto sempre usa a versão que está no lockfile dele.

> **Instalou só no projeto?** O binário fica em `node_modules/.bin`, que não está no PATH. Troque
> `codify` por `npx codify` (npm/pnpm) ou `bunx codify` (bun), ou use os scripts do `package.json`.
> O primeiro comando num projeto novo é sempre o `init`: `npx codify init` / `bunx codify init`.
>
> Também dá para chamar o binário pelo caminho, sem `npx` nem `bunx`:
>
> ```powershell
> .\node_modules\.bin\codify setup     # PowerShell (Windows)
> ./node_modules/.bin/codify setup     # Git Bash, Linux e macOS
> ```
>
> Rode sempre da raiz do projeto, onde está o `node_modules`.

Confira:

```bash
codify --version        # global
npx codify --version    # só no projeto (npm/pnpm)
bunx codify --version   # só no projeto (bun)
```

## Autocomplete no terminal (Tab)

Funciona no **PowerShell 7** (`pwsh`), no **zsh** e no **bash** (Git Bash). Windows PowerShell 5.1 não é suportado.

- `codify <Tab>` completa os comandos; `codify dev --<Tab>` as flags; `codify dev --only=<Tab>` os serviços do
  `orbita.config.mjs`.
- Texto cinza com a sugestão do comando (pwsh e zsh); **Tab** aceita. Quando o `codify setup` termina, a
  sugestão é `codify dev`. No bash não há texto cinza: o `codify dev` já aparece digitado no prompt.

O `codify setup` pergunta no final se deve ligar. Para ligar (ou desligar) quando quiser:

```bash
codify completion instalar                  # no shell em que você está
codify completion instalar --shell=powershell,zsh,bash
codify completion remover
codify completion zsh                       # só imprime o script, sem tocar em nada
```

O comando grava o script em `~/.codify/completion.<shell>` e acrescenta um bloco (entre `# >>> codify órbita >>>` e
`# <<< codify órbita <<<`) ao perfil: o `$PROFILE` do pwsh, o `~/.zshrc` ou o `~/.bashrc`. Rodar de novo troca o bloco
em vez de duplicar, e a primeira alteração deixa uma cópia do original em `<perfil>.codify.bak`. Abra um novo
terminal depois de ligar. No pwsh, o texto cinza precisa do PowerShell 7.2+ e do módulo PSReadLine (já vem junto).

## Problemas comuns

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| `401 Unauthorized` | Token ausente, expirado ou sem `read:packages` | Gere outro token e atualize o `~/.npmrc` |
| `403 Forbidden` | Token sem autorização da organização (SSO) | **Configure SSO** no token e autorize a CodifyTech |
| `404 Not Found` | Falta a linha `@codifytech:registry=…` | Adicione-a ao `~/.npmrc` |
| `codify` não é reconhecido | Instalou só no projeto (o binário não está no PATH) | Use `npx codify <comando>`, `bunx codify <comando>`, `.\node_modules\.bin\codify <comando>`, um script do `package.json` (`npm run dev`), ou instale global com `bun install --global @codifytech/orbita` |
| `O orbita.config.mjs importa @codifytech/orbita, mas o pacote não está instalado` | Só tem o `codify` global | Rode `bun install --save-dev @codifytech/orbita` no projeto |

## Publicar uma versão (mantenedores)

A publicação usa o registry configurado em `publishConfig` do `package.json`. Ela precisa de um token
com o escopo **`write:packages`**.

```bash
npm test                  # nunca publique com teste quebrado
npm version minor         # ajusta a versão (e cria a tag, se for um repositório git)
npm publish
```

O campo `files` do `package.json` já limita o que vai no pacote: `bin/`, `src/` e `docs/`.
