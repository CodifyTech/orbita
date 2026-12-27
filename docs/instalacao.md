# Instalação

O Órbita é um pacote público no npm: não precisa de conta nem de token. Requer **Node 24 ou superior**.

```bash
# No projeto (recomendado): fixa a versão do Órbita no lockfile, para o time todo
npm install --save-dev @codifytech/orbita

# Opcional: o comando `codify` disponível em qualquer pasta
npm install --global @codifytech/orbita
```

Com bun, pnpm ou yarn também funciona.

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
| `codify` não é reconhecido | Instalou só no projeto (o binário não está no PATH) | Use `npx codify <comando>`, `bunx codify <comando>`, `.\node_modules\.bin\codify <comando>`, um script do `package.json` (`npm run dev`), ou instale global com `npm install --global @codifytech/orbita` |
| `O orbita.config.mjs importa @codifytech/orbita, mas o pacote não está instalado` | Só tem o `codify` global | Rode `npm install --save-dev @codifytech/orbita` no projeto |

## Publicar uma versão (mantenedores)

A publicação vai para o registry público do npm (`publishConfig` do `package.json`). É preciso estar
autenticado (`npm login`) e ser membro da organização `codifytech` no npm.

```bash
pnpm test                 # nunca publique com teste quebrado
npm version minor         # ajusta a versão (e cria a tag, se for um repositório git)
npm publish
```

O campo `files` do `package.json` já limita o que vai no pacote: `bin/`, `src/` e `docs/` (o npm inclui sozinho o `README.md` e o `LICENSE`).
